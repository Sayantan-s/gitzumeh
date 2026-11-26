import { InjectQueue } from '@nestjs/bullmq';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import {
  AppException,
  badRequest,
  ErrorCode,
  invalidState,
  notFound,
} from '../common/error-codes.js';
import { idCursorArgs, toPage } from '../common/pagination.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma, SyncJob, SyncType } from '../generated/prisma/client.js';
import { RateLimitCoordinator } from '../github/rate-limit.coordinator.js';
import { QueueName, type SyncAccountJob } from '../queue/queues.js';
import { SyncScheduler } from './sync-scheduler.service.js';
import type { ListSyncJobs, StartSync } from './sync.schemas.js';

export function toSyncJobResponse(
  s: SyncJob & {
    checkpoints?: {
      repositoryId: string;
      page: number | null;
      lastProcessedAt: Date | null;
      completedAt: Date | null;
    }[];
  },
) {
  return {
    id: s.id,
    githubAccountId: s.githubAccountId,
    syncType: s.syncType,
    status: s.status,
    stage: s.stage,
    repositoryIds: s.repositoryIds,
    progress: s.progress ?? {},
    warnings: s.warnings ?? [],
    cancelRequested: Boolean(s.cancelRequestedAt),
    lastErrorCode: s.lastErrorCode,
    attempt: s.attempt,
    createdAt: s.createdAt,
    startedAt: s.startedAt,
    completedAt: s.completedAt,
    lastHeartbeatAt: s.heartbeatAt,
    checkpoints: s.checkpoints?.map((c) => ({
      repositoryId: c.repositoryId,
      nextPage: c.page,
      lastProcessedAt: c.lastProcessedAt,
      completedAt: c.completedAt,
    })),
  };
}

@Injectable()
export class SyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rateLimits: RateLimitCoordinator,
    private readonly scheduler: SyncScheduler,
    @InjectQueue(QueueName.GITHUB_SYNC)
    private readonly queue: Queue<SyncAccountJob>,
  ) {}

  async start(
    user: AuthUser,
    m: WorkspaceMembership,
    accountId: string,
    body: StartSync,
    requestId?: string,
  ) {
    const account = await this.prisma.gitHubAccount.findFirst({
      where: { id: accountId, workspaceId: m.workspaceId },
    });
    if (!account) throw notFound('GitHub account not found.');
    if (account.status !== 'ACTIVE')
      throw new AppException(
        ErrorCode.GITHUB_REAUTH_REQUIRED,
        'Reconnect this GitHub account before syncing.',
        HttpStatus.CONFLICT,
      );

    const repositoryIds = [...new Set(body.repositoryIds ?? [])];
    if (repositoryIds.length > 0) {
      const reachable = await this.prisma.repository.count({
        where: {
          id: { in: repositoryIds },
          workspaceId: m.workspaceId,
          access: { some: { githubAccountId: accountId, revokedAt: null } },
        },
      });
      if (reachable !== repositoryIds.length)
        throw badRequest(
          'Some repositories are not accessible through this GitHub account.',
        );
    }
    return this.create(
      m.workspaceId,
      accountId,
      body.syncType,
      repositoryIds,
      user.id,
      requestId,
    );
  }

  private async create(
    workspaceId: string,
    githubAccountId: string,
    syncType: SyncType,
    repositoryIds: string[],
    userId: string | null,
    requestId?: string | null,
    attempt = 1,
  ) {
    const job = await this.scheduler.create({
      workspaceId,
      githubAccountId,
      syncType,
      repositoryIds,
      userId,
      requestId,
      attempt,
    });
    return { syncJobId: job.id, status: job.status };
  }

  async list(m: WorkspaceMembership, q: ListSyncJobs) {
    const where: Prisma.SyncJobWhereInput = {
      workspaceId: m.workspaceId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.githubAccountId ? { githubAccountId: q.githubAccountId } : {}),
    };
    const rows = await this.prisma.syncJob.findMany({
      where,
      orderBy: { id: 'desc' },
      ...idCursorArgs(q),
    });
    return toPage(rows, q.limit).map((s) => toSyncJobResponse(s));
  }

  async get(m: WorkspaceMembership, jobId: string) {
    const s = await this.prisma.syncJob.findFirst({
      where: { id: jobId, workspaceId: m.workspaceId },
      include: { checkpoints: true },
    });
    if (!s) throw notFound('Sync job not found.');
    return toSyncJobResponse(s);
  }

  /** A retry is a new job with the same scope, so the failed attempt's history stays. */
  async retry(
    user: AuthUser,
    m: WorkspaceMembership,
    jobId: string,
    requestId?: string,
  ) {
    const s = await this.prisma.syncJob.findFirst({
      where: { id: jobId, workspaceId: m.workspaceId },
    });
    if (!s) throw notFound('Sync job not found.');
    if (!['FAILED', 'PARTIAL', 'CANCELLED'].includes(s.status))
      throw invalidState(
        'Only failed, partial or cancelled syncs can be retried.',
      );
    const account = await this.prisma.gitHubAccount.findFirst({
      where: { id: s.githubAccountId, workspaceId: m.workspaceId },
    });
    if (account?.status !== 'ACTIVE')
      throw new AppException(
        ErrorCode.GITHUB_REAUTH_REQUIRED,
        'Reconnect this GitHub account before syncing.',
        HttpStatus.CONFLICT,
      );
    return this.create(
      m.workspaceId,
      s.githubAccountId,
      s.syncType,
      s.repositoryIds,
      user.id,
      requestId,
      s.attempt + 1,
    );
  }

  async cancel(m: WorkspaceMembership, jobId: string) {
    const s = await this.prisma.syncJob.findFirst({
      where: { id: jobId, workspaceId: m.workspaceId },
    });
    if (!s) throw notFound('Sync job not found.');
    if (!['QUEUED', 'RUNNING'].includes(s.status))
      throw invalidState('This sync has already finished.');
    await this.prisma.syncJob.update({
      where: { id: s.id },
      data: { cancelRequestedAt: new Date() },
    });
    if (s.status === 'QUEUED') {
      const queued = await this.queue.getJob(`sync.${s.id}`);
      if (queued && (await queued.isWaiting())) {
        await queued.remove().catch(() => undefined);
        await this.prisma.syncJob.updateMany({
          where: { id: s.id, status: 'QUEUED' },
          data: { status: 'CANCELLED', stage: 'DONE', completedAt: new Date() },
        });
      }
    }
    return this.get(m, jobId);
  }

  async accountStatus(m: WorkspaceMembership, accountId: string) {
    const account = await this.prisma.gitHubAccount.findFirst({
      where: { id: accountId, workspaceId: m.workspaceId },
    });
    if (!account) throw notFound('GitHub account not found.');
    const [latest, lastSuccess] = await Promise.all([
      this.prisma.syncJob.findFirst({
        where: { workspaceId: m.workspaceId, githubAccountId: accountId },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.syncJob.findFirst({
        where: {
          workspaceId: m.workspaceId,
          githubAccountId: accountId,
          status: { in: ['COMPLETED', 'PARTIAL'] },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return {
      accountStatus: account.status,
      latestJob: latest ? toSyncJobResponse(latest) : null,
      lastSuccessfulSyncAt: lastSuccess?.completedAt ?? null,
      rateLimit: await this.rateLimits.state(accountId),
    };
  }

  /** Manual refresh of one repository through an active identity that can reach it. */
  async syncRepository(
    user: AuthUser,
    m: WorkspaceMembership,
    repositoryId: string,
    requestId?: string,
  ) {
    const repo = await this.prisma.repository.findFirst({
      where: { id: repositoryId, workspaceId: m.workspaceId, archivedAt: null },
      include: {
        access: {
          where: { revokedAt: null, githubAccount: { status: 'ACTIVE' } },
          select: { githubAccountId: true },
        },
      },
    });
    if (!repo) throw notFound('Repository not found.');
    if (!repo.isSelected)
      throw invalidState('Select the repository before syncing it.');
    const accountId = repo.access[0]?.githubAccountId;
    if (!accountId)
      throw new AppException(
        ErrorCode.GITHUB_REAUTH_REQUIRED,
        'No active GitHub account can reach this repository.',
        HttpStatus.CONFLICT,
      );
    return this.create(
      m.workspaceId,
      accountId,
      'MANUAL',
      [repo.id],
      user.id,
      requestId,
    );
  }

  async repositoryStatus(m: WorkspaceMembership, repositoryId: string) {
    const repo = await this.prisma.repository.findFirst({
      where: { id: repositoryId, workspaceId: m.workspaceId },
    });
    if (!repo) throw notFound('Repository not found.');
    const checkpoint = await this.prisma.syncCheckpoint.findFirst({
      where: { workspaceId: m.workspaceId, repositoryId },
      orderBy: { updatedAt: 'desc' },
      include: { syncJob: true },
    });
    const pullRequests = await this.prisma.pullRequest.count({
      where: { workspaceId: m.workspaceId, repositoryId },
    });
    return {
      repositoryId,
      isSelected: repo.isSelected,
      lastSyncedAt: repo.lastSyncedAt,
      pullRequests,
      latestJob: checkpoint
        ? {
            ...toSyncJobResponse(checkpoint.syncJob),
            repository: {
              nextPage: checkpoint.page,
              lastProcessedAt: checkpoint.lastProcessedAt,
              completedAt: checkpoint.completedAt,
            },
          }
        : null,
    };
  }
}
