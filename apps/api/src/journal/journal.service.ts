import { InjectQueue } from '@nestjs/bullmq';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import {
  AppException,
  ErrorCode,
  invalidState,
  notFound,
} from '../common/error-codes.js';
import { idCursorArgs, toPage } from '../common/pagination.js';
import { fromDbDate, toDbDate } from '../common/schemas.js';
import { ConsentCoreService } from '../consent/consent-core.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma, WorkSummary } from '../generated/prisma/client.js';
import { JobName, QueueName, type JournalJob } from '../queue/queues.js';
import { UsageService } from '../usage/usage.service.js';
import type {
  EditSummary,
  GenerateSummary,
  ListSummaries,
} from './journal.schemas.js';

export const toSummaryResponse = (s: WorkSummary) => ({
  id: s.id,
  periodType: s.periodType,
  periodStart: fromDbDate(s.periodStart),
  periodEnd: fromDbDate(s.periodEnd),
  timezone: s.timezone,
  companyId: s.companyId,
  version: s.version,
  status: s.status,
  stale: s.stale,
  // The user's edit wins over generated content; both are kept.
  content: s.userEditedContent ?? s.content,
  generatedContent: s.content,
  userEdited: s.userEditedContent !== null,
  provenance: { model: s.model, promptVersion: s.promptVersion },
  errorCode: s.status === 'FAILED' ? s.errorCode : null,
  generatedAt: s.generatedAt,
  createdAt: s.createdAt,
});

@Injectable()
export class JournalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly consent: ConsentCoreService,
    private readonly usage: UsageService,
    @InjectQueue(QueueName.JOURNAL) private readonly queue: Queue<JournalJob>,
  ) {}

  async list(m: WorkspaceMembership, q: ListSummaries) {
    const where: Prisma.WorkSummaryWhereInput = {
      workspaceId: m.workspaceId,
      ...(q.periodType ? { periodType: q.periodType } : {}),
      ...(q.companyId ? { companyId: q.companyId } : {}),
      ...(q.from ? { periodEnd: { gte: toDbDate(q.from)! } } : {}),
      ...(q.to ? { periodStart: { lte: toDbDate(q.to)! } } : {}),
    };
    const rows = await this.prisma.workSummary.findMany({
      where,
      orderBy: { id: 'desc' },
      ...idCursorArgs(q),
    });
    return toPage(rows, q.limit).map(toSummaryResponse);
  }

  async get(m: WorkspaceMembership, id: string) {
    return toSummaryResponse(await this.find(m.workspaceId, id));
  }

  async generate(
    user: AuthUser,
    m: WorkspaceMembership,
    body: GenerateSummary,
    requestId?: string,
  ) {
    if (body.companyId) {
      const c = await this.prisma.company.findFirst({
        where: {
          id: body.companyId,
          workspaceId: m.workspaceId,
          archivedAt: null,
        },
      });
      if (!c) throw notFound('Company not found.');
    }
    await this.assertAllowed(user, m);
    const summary = await this.prisma.$transaction(async (tx) => {
      const key = `${m.workspaceId}:${body.periodType}:${body.periodStart}:${body.periodEnd}:${body.companyId ?? ''}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
      const last = await tx.workSummary.findFirst({
        where: {
          workspaceId: m.workspaceId,
          periodType: body.periodType,
          periodStart: toDbDate(body.periodStart)!,
          periodEnd: toDbDate(body.periodEnd)!,
          companyId: body.companyId ?? null,
        },
        orderBy: { version: 'desc' },
      });
      if (last && (last.status === 'QUEUED' || last.status === 'PROCESSING'))
        return last;
      return tx.workSummary.create({
        data: {
          workspaceId: m.workspaceId,
          companyId: body.companyId ?? null,
          periodType: body.periodType,
          periodStart: toDbDate(body.periodStart)!,
          periodEnd: toDbDate(body.periodEnd)!,
          timezone: body.timezone,
          version: (last?.version ?? 0) + 1,
          requestedByUserId: user.id,
        },
      });
    });
    await this.enqueue(summary, requestId);
    return {
      summaryId: summary.id,
      status: summary.status,
      version: summary.version,
    };
  }

  /** A new version; the previous one (and any user edit on it) is kept. */
  async regenerate(
    user: AuthUser,
    m: WorkspaceMembership,
    id: string,
    requestId?: string,
  ) {
    const s = await this.find(m.workspaceId, id);
    return this.generate(
      user,
      m,
      {
        periodType: s.periodType,
        periodStart: fromDbDate(s.periodStart)!,
        periodEnd: fromDbDate(s.periodEnd)!,
        timezone: s.timezone,
        companyId: s.companyId,
      },
      requestId,
    );
  }

  async edit(m: WorkspaceMembership, id: string, body: EditSummary) {
    const s = await this.find(m.workspaceId, id);
    if (s.status !== 'COMPLETED')
      throw invalidState('Only completed summaries can be edited.');
    const known = new Set(
      ((s.content as { sources?: { pullRequestIds?: string[] } } | null)
        ?.sources?.pullRequestIds ?? []) as string[],
    );
    const highlights = body.content.highlights.map((h) => ({
      ...h,
      pullRequestIds: h.pullRequestIds.filter((p) => known.has(p)),
    }));
    const updated = await this.prisma.workSummary.update({
      where: { id: s.id },
      data: {
        userEditedContent: {
          ...body.content,
          highlights,
        } as Prisma.InputJsonValue,
      },
    });
    return toSummaryResponse(updated);
  }

  private async assertAllowed(user: AuthUser, m: WorkspaceMembership) {
    if (
      !(await this.consent.active(m.workspaceId, user.id, 'JOURNAL_GENERATION'))
    ) {
      throw new AppException(
        ErrorCode.CONSENT_REQUIRED,
        'Grant journal generation consent first.',
        HttpStatus.FORBIDDEN,
        { scope: 'JOURNAL_GENERATION' },
      );
    }
    await this.usage.assertWithinLimit(m.workspaceId);
  }

  private async enqueue(s: WorkSummary, requestId?: string) {
    await this.queue.add(
      JobName.GENERATE_SUMMARY,
      {
        v: 1,
        workspaceId: s.workspaceId,
        summaryId: s.id,
        requestedByUserId: s.requestedByUserId,
        requestId: requestId ?? null,
      },
      { jobId: `summary.${s.id}`, attempts: 3 },
    );
  }

  private async find(workspaceId: string, id: string) {
    const s = await this.prisma.workSummary.findFirst({
      where: { id, workspaceId },
    });
    if (!s) throw notFound('Summary not found.');
    return s;
  }
}
