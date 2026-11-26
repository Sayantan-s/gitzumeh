import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import type { ActivityFilters } from './activity.schemas.js';

/**
 * Timezone-aware aggregation in SQL. Event timestamps are stored as UTC in
 * `timestamp` columns, so the local time is ("eventAt" AT TIME ZONE 'UTC') AT TIME ZONE tz;
 * PostgreSQL applies the zone's rules, including daylight-saving transitions.
 * Local range bounds are converted back to UTC so the (workspaceId, eventAt) index applies.
 */
@Injectable()
export class ActivityRepository {
  constructor(private readonly prisma: PrismaService) {}

  private local(tz: string) {
    return Prisma.sql`((e."eventAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz})`;
  }

  /** `YYYY-MM-DD` local midnight in tz, as a UTC timestamp. */
  private utcBound(date: string, tz: string) {
    return Prisma.sql`((${date}::timestamp AT TIME ZONE ${tz}) AT TIME ZONE 'UTC')`;
  }

  private where(
    workspaceId: string,
    tz: string,
    from: string,
    toExclusive: string,
    f: ActivityFilters,
    eventType?: string,
  ) {
    const parts = [
      Prisma.sql`e."workspaceId" = ${workspaceId}`,
      Prisma.sql`e."eventAt" >= ${this.utcBound(from, tz)}`,
      Prisma.sql`e."eventAt" < ${this.utcBound(toExclusive, tz)}`,
    ];
    if (f.repositoryId)
      parts.push(Prisma.sql`e."repositoryId" = ${f.repositoryId}`);
    if (f.githubAccountId)
      parts.push(Prisma.sql`e."githubAccountId" = ${f.githubAccountId}`);
    if (eventType) parts.push(Prisma.sql`e."eventType"::text = ${eventType}`);
    if (f.companyId) {
      // Repository mapping first; identity mapping as well; both honour validity windows.
      parts.push(Prisma.sql`(
        EXISTS (SELECT 1 FROM "CompanyRepository" cr
                WHERE cr."companyId" = ${f.companyId} AND cr."workspaceId" = ${workspaceId} AND cr."repositoryId" = e."repositoryId"
                  AND (cr."validFrom" IS NULL OR e."eventAt" >= cr."validFrom")
                  AND (cr."validTo" IS NULL OR e."eventAt" < cr."validTo" + interval '1 day'))
        OR EXISTS (SELECT 1 FROM "CompanyGitHubAccount" ca
                WHERE ca."companyId" = ${f.companyId} AND ca."workspaceId" = ${workspaceId} AND ca."githubAccountId" = e."githubAccountId"
                  AND (ca."validFrom" IS NULL OR e."eventAt" >= ca."validFrom")
                  AND (ca."validTo" IS NULL OR e."eventAt" < ca."validTo" + interval '1 day'))
      )`);
    }
    return Prisma.join(parts, ' AND ');
  }

  /** Counts per local bucket and event type. `unit` is a fixed whitelist value, never input. */
  async countsBy(
    unit: 'day' | 'week' | 'month' | 'quarter' | 'year',
    workspaceId: string,
    tz: string,
    from: string,
    toExclusive: string,
    f: ActivityFilters,
  ) {
    const bucket = Prisma.sql`to_char(date_trunc(${unit}, ${this.local(tz)})::date, 'YYYY-MM-DD')`;
    return this.prisma.$queryRaw<
      { bucket: string; eventType: string; count: number }[]
    >`
      SELECT ${bucket} AS bucket, e."eventType"::text AS "eventType", count(*)::int AS count
      FROM "ActivityEvent" e
      WHERE ${this.where(workspaceId, tz, from, toExclusive, f)}
      GROUP BY 1, 2
      ORDER BY 1`;
  }

  async events(
    workspaceId: string,
    tz: string,
    from: string,
    toExclusive: string,
    f: ActivityFilters,
    opts: {
      limit: number;
      before?: { at: Date; id: string };
      eventType?: string;
    },
  ) {
    const cursor = opts.before
      ? Prisma.sql`AND (e."eventAt", e.id) < (${opts.before.at}, ${opts.before.id})`
      : Prisma.empty;
    return this.prisma.$queryRaw<
      {
        id: string;
        eventType: string;
        eventAt: Date;
        localDate: string;
        githubAccountId: string;
        repositoryId: string | null;
        repositoryFullName: string | null;
        pullRequestId: string | null;
        pullRequestNumber: number | null;
        pullRequestTitle: string | null;
        sourceUrl: string | null;
        metadata: unknown;
      }[]
    >`
      SELECT e.id, e."eventType"::text AS "eventType", e."eventAt",
             to_char(${this.local(tz)}::date, 'YYYY-MM-DD') AS "localDate",
             e."githubAccountId", e."repositoryId", r."fullName" AS "repositoryFullName",
             e."pullRequestId", pr.number AS "pullRequestNumber", pr.title AS "pullRequestTitle",
             e."sourceUrl", e.metadata
      FROM "ActivityEvent" e
      LEFT JOIN "Repository" r ON r.id = e."repositoryId"
      LEFT JOIN "PullRequest" pr ON pr.id = e."pullRequestId"
      WHERE ${this.where(workspaceId, tz, from, toExclusive, f, opts.eventType)} ${cursor}
      ORDER BY e."eventAt" DESC, e.id DESC
      LIMIT ${opts.limit}`;
  }
}
