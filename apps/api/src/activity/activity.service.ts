import { Injectable } from '@nestjs/common';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import { badRequest } from '../common/error-codes.js';
import { addDays, daysBetween, eachDay, localDate } from '../common/dates.js';
import { decodeCursor, encodeCursor, Page } from '../common/pagination.js';
import { PrismaService } from '../database/prisma.service.js';
import { UsersService } from '../users/users.service.js';
import {
  ACTIVITY_SCORE_VERSION,
  activityLevel,
  weighted,
  type DayCounts,
} from './activity-score.js';
import { ActivityRepository } from './activity.repository.js';
import type {
  ActivityFilters,
  DailyQuery,
  HeatmapQuery,
  RollupQuery,
  TimelineQuery,
} from './activity.schemas.js';

type DataStatus = 'COMPLETE' | 'PARTIAL' | 'NOT_SYNCED';
const MAX_RANGE_DAYS = 5 * 366;

const emptyCounts = (): DayCounts => ({
  commits: 0,
  prsOpened: 0,
  prsMerged: 0,
  prsClosed: 0,
  reviews: 0,
});
const FIELD: Record<string, keyof DayCounts> = {
  COMMIT_AUTHORED: 'commits',
  PR_OPENED: 'prsOpened',
  PR_MERGED: 'prsMerged',
  PR_CLOSED: 'prsClosed',
  REVIEW_SUBMITTED: 'reviews',
};

@Injectable()
export class ActivityService {
  constructor(
    private readonly repo: ActivityRepository,
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
  ) {}

  async heatmap(user: AuthUser, m: WorkspaceMembership, q: HeatmapQuery) {
    const tz = q.timezone ?? (await this.users.timezoneOf(user.id));
    const year = q.year ?? Number(localDate(new Date(), tz).slice(0, 4));
    const from = `${year}-01-01`;
    const to = `${year}-12-31`;
    const filters = this.filters(q);
    const rows = await this.repo.countsBy(
      'day',
      m.workspaceId,
      tz,
      from,
      addDays(to, 1),
      filters,
    );
    const byDay = this.fold(rows);
    const coverage = await this.coverage(m.workspaceId, filters, tz);
    const max = Math.max(0, ...[...byDay.values()].map(weighted));
    const days = eachDay(from, to).map((date) => {
      const c = byDay.get(date) ?? emptyCounts();
      return {
        date,
        commits: c.commits,
        prsOpened: c.prsOpened,
        prsMerged: c.prsMerged,
        prsClosed: c.prsClosed,
        reviews: c.reviews,
        issuesClosed: 0, // issues are not ingested in V1
        eventCount:
          c.commits + c.prsOpened + c.prsMerged + c.prsClosed + c.reviews,
        activityScore: activityLevel(weighted(c), max),
        dataStatus: coverage.statusFor(date),
      };
    });
    return {
      year,
      timezone: tz,
      activityScoreVersion: ACTIVITY_SCORE_VERSION,
      coverage: coverage.summary,
      days,
    };
  }

  async daily(
    user: AuthUser,
    m: WorkspaceMembership,
    date: string,
    q: DailyQuery,
  ) {
    const tz = q.timezone ?? (await this.users.timezoneOf(user.id));
    const filters = this.filters(q);
    const events = await this.repo.events(
      m.workspaceId,
      tz,
      date,
      addDays(date, 1),
      filters,
      { limit: 500 },
    );
    const counts = emptyCounts();
    for (const e of events) counts[FIELD[e.eventType]]++;
    const coverage = await this.coverage(m.workspaceId, filters, tz);
    return {
      date,
      timezone: tz,
      ...counts,
      eventCount: events.length,
      dataStatus: coverage.statusFor(date),
      truncated: events.length === 500,
      events: events.map((e) => this.toEvent(e)),
    };
  }

  async timeline(user: AuthUser, m: WorkspaceMembership, q: TimelineQuery) {
    const tz = q.timezone ?? (await this.users.timezoneOf(user.id));
    const today = localDate(new Date(), tz);
    const to = q.to ?? today;
    const from = q.from ?? addDays(to, -365);
    this.assertRange(from, to);
    const c = decodeCursor(q.cursor);
    const before =
      c && typeof c.value === 'string'
        ? { at: new Date(c.value), id: c.id }
        : undefined;
    const rows = await this.repo.events(
      m.workspaceId,
      tz,
      from,
      addDays(to, 1),
      this.filters(q),
      { limit: q.limit + 1, before, eventType: q.eventType },
    );
    const items = rows.slice(0, q.limit);
    const last = items[items.length - 1];
    const next =
      rows.length > q.limit && last
        ? encodeCursor(last.eventAt, last.id)
        : null;
    return new Page(
      items.map((e) => this.toEvent(e)),
      next,
    );
  }

  async rollup(
    user: AuthUser,
    m: WorkspaceMembership,
    unit: 'week' | 'month' | 'quarter' | 'year',
    q: RollupQuery,
  ) {
    const tz = q.timezone ?? (await this.users.timezoneOf(user.id));
    const today = localDate(new Date(), tz);
    const to = q.to ?? today;
    const from =
      q.from ??
      (unit === 'year'
        ? `${Number(to.slice(0, 4)) - 4}-01-01`
        : `${to.slice(0, 4)}-01-01`);
    this.assertRange(from, to);
    const rows = await this.repo.countsBy(
      unit,
      m.workspaceId,
      tz,
      from,
      addDays(to, 1),
      this.filters(q),
    );
    const buckets = this.fold(rows);
    const coverage = await this.coverage(m.workspaceId, this.filters(q), tz);
    return {
      period: unit,
      timezone: tz,
      from,
      to,
      // Weeks start on Monday (ISO-8601), the bucket key is the period's first local day.
      periods: [...buckets.entries()].map(([start, c]) => ({
        periodStart: start,
        ...c,
        eventCount:
          c.commits + c.prsOpened + c.prsMerged + c.prsClosed + c.reviews,
      })),
      coverage: coverage.summary,
    };
  }

  private fold(rows: { bucket: string; eventType: string; count: number }[]) {
    const map = new Map<string, DayCounts>();
    for (const r of rows) {
      const c = map.get(r.bucket) ?? emptyCounts();
      const field = FIELD[r.eventType];
      if (field) c[field] += r.count;
      map.set(r.bucket, c);
    }
    return map;
  }

  /**
   * "No activity" vs "not synced": a day is COMPLETE only when every relevant
   * identity had a successful sync after it; days after the oldest successful sync
   * (or with a partial sync) are PARTIAL; with no successful sync, NOT_SYNCED.
   */
  private async coverage(workspaceId: string, f: ActivityFilters, tz: string) {
    const accounts = await this.prisma.gitHubAccount.findMany({
      where: {
        workspaceId,
        ...(f.githubAccountId ? { id: f.githubAccountId } : {}),
      },
      select: {
        id: true,
        syncJobs: {
          where: { status: { in: ['COMPLETED', 'PARTIAL'] } },
          orderBy: { completedAt: 'desc' },
          take: 1,
          select: { status: true, completedAt: true },
        },
      },
    });
    const synced = accounts.filter((a) => a.syncJobs[0]?.completedAt);
    if (synced.length === 0) {
      return {
        summary: { status: 'NOT_SYNCED' as DataStatus, completeThrough: null },
        statusFor: () => 'NOT_SYNCED' as DataStatus,
      };
    }
    const oldest = synced
      .map((a) => a.syncJobs[0].completedAt!)
      .reduce((a, b) => (a < b ? a : b));
    const completeThrough = localDate(oldest, tz);
    const base: DataStatus =
      synced.length < accounts.length ||
      synced.some((a) => a.syncJobs[0].status === 'PARTIAL')
        ? 'PARTIAL'
        : 'COMPLETE';
    return {
      summary: {
        status: base,
        completeThrough,
        accounts: accounts.length,
        syncedAccounts: synced.length,
      },
      statusFor: (date: string): DataStatus =>
        date > completeThrough ? 'PARTIAL' : base,
    };
  }

  private toEvent(
    e: Awaited<ReturnType<ActivityRepository['events']>>[number],
  ) {
    return {
      id: e.id,
      eventType: e.eventType,
      eventAt: e.eventAt,
      localDate: e.localDate,
      githubAccountId: e.githubAccountId,
      repository: e.repositoryId
        ? { id: e.repositoryId, fullName: e.repositoryFullName }
        : null,
      pullRequest: e.pullRequestId
        ? {
            id: e.pullRequestId,
            number: e.pullRequestNumber,
            title: e.pullRequestTitle,
          }
        : null,
      sourceUrl: e.sourceUrl,
      metadata: e.metadata ?? {},
    };
  }

  private filters(q: ActivityFilters): ActivityFilters {
    return {
      companyId: q.companyId,
      repositoryId: q.repositoryId,
      githubAccountId: q.githubAccountId,
    };
  }

  private assertRange(from: string, to: string) {
    if (daysBetween(from, to) > MAX_RANGE_DAYS)
      throw badRequest('Date range is too large (maximum 5 years).');
  }
}
