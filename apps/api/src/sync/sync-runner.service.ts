import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { PrismaService } from '../database/prisma.service.js';
import type { SyncJob } from '../generated/prisma/client.js';
import { GitHubClientFactory } from '../github/github-client.factory.js';
import { classifyGitHubError, GitHubError } from '../github/github-errors.js';
import { RepositoryDiscoveryService } from '../github/repository-discovery.service.js';
import {
  JobName,
  QueueName,
  type AchievementRefreshJob,
  type SyncAccountJob,
  type SyncPullRequestJob,
  type SyncRepositoryJob,
} from '../queue/queues.js';
import { PullRequestSyncService } from './pull-request-sync.service.js';
import {
  addWarning,
  incrementProgress,
  setStage,
  type Progress,
} from './sync-progress.js';

const PAGE_SIZE = 50;
const INCREMENTAL_OVERLAP_MS = 10 * 60_000;
const PULLS = 'pulls';

/**
 * Worker-side sync engine (sync-engine.md). PostgreSQL holds the durable state: the
 * SyncJob row, its progress counters and per-repository checkpoints. A checkpoint
 * advances only after its page's records are persisted, so a crash resumes at the
 * last persisted page and reruns are absorbed by idempotent upserts.
 */
@Injectable()
export class SyncRunner {
  private readonly logger = new Logger(SyncRunner.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clients: GitHubClientFactory,
    private readonly discovery: RepositoryDiscoveryService,
    private readonly prSync: PullRequestSyncService,
    @InjectQueue(QueueName.GITHUB_SYNC) private readonly syncQueue: Queue,
    @InjectQueue(QueueName.ACHIEVEMENT)
    private readonly achievementQueue: Queue<AchievementRefreshJob>,
  ) {}

  // ---------------------------------------------------------------- account

  async runAccount(job: SyncAccountJob) {
    const sync = await this.load(job.workspaceId, job.syncJobId);
    if (!sync || isTerminal(sync.status)) return;
    if (await this.cancelIfRequested(sync)) return;

    const account = await this.prisma.gitHubAccount.findFirst({
      where: { id: job.githubAccountId, workspaceId: job.workspaceId },
    });
    if (!account || account.status !== 'ACTIVE') {
      await this.fail(sync.id, 'GITHUB_REAUTH_REQUIRED');
      return;
    }

    await this.prisma.syncJob.updateMany({
      where: { id: sync.id, status: { in: ['QUEUED', 'RUNNING'] } },
      data: {
        status: 'RUNNING',
        startedAt: sync.startedAt ?? new Date(),
        stage: 'DISCOVERING_REPOSITORIES',
        heartbeatAt: new Date(),
      },
    });

    // Refresh access before a full import; incremental runs trust recent discovery.
    if (sync.syncType !== 'INCREMENTAL')
      await this.discovery.discover(job.workspaceId, account.id);

    const repositories = await this.prisma.repository.findMany({
      where: {
        workspaceId: job.workspaceId,
        archivedAt: null,
        isSelected: true,
        access: { some: { githubAccountId: account.id, revokedAt: null } },
        ...(sync.repositoryIds.length > 0
          ? { id: { in: sync.repositoryIds } }
          : {}),
      },
      select: { id: true },
    });

    if (repositories.length === 0) {
      await addWarning(this.prisma, sync.id, {
        code: 'NO_SELECTED_REPOSITORIES',
      });
      await this.prisma.syncJob.updateMany({
        where: { id: sync.id, status: 'RUNNING' },
        data: {
          status: 'COMPLETED',
          stage: 'DONE',
          completedAt: new Date(),
          progress: { reposTotal: 0, reposDone: 0 },
        },
      });
      return;
    }

    // Set (not add) the total, so a retried account job doesn't double it.
    await this.prisma.$executeRaw`
      UPDATE "SyncJob" SET progress = COALESCE(progress, '{}'::jsonb) || jsonb_build_object('reposTotal', ${repositories.length}::int)
      WHERE id = ${sync.id}`;
    await setStage(this.prisma, sync.id, 'FETCHING_PULL_REQUESTS');
    await this.syncQueue.addBulk(
      repositories.map((r) => ({
        name: JobName.SYNC_REPOSITORY,
        data: {
          v: 1,
          workspaceId: job.workspaceId,
          syncJobId: sync.id,
          repositoryId: r.id,
          requestId: job.requestId,
        } satisfies SyncRepositoryJob,
        opts: { jobId: `sync.${sync.id}.repo.${r.id}` },
      })),
    );
  }

  // ------------------------------------------------------------- repository

  async runRepository(job: SyncRepositoryJob) {
    const sync = await this.load(job.workspaceId, job.syncJobId);
    if (!sync || sync.status !== 'RUNNING') return;
    if (await this.cancelIfRequested(sync)) return;

    const repo = await this.prisma.repository.findFirst({
      where: { id: job.repositoryId, workspaceId: job.workspaceId },
      include: {
        access: {
          where: { githubAccountId: sync.githubAccountId, revokedAt: null },
        },
      },
    });
    const checkpoint = await this.prisma.syncCheckpoint.upsert({
      where: {
        syncJobId_repositoryId_resourceType: {
          syncJobId: sync.id,
          repositoryId: job.repositoryId,
          resourceType: PULLS,
        },
      },
      create: {
        workspaceId: job.workspaceId,
        syncJobId: sync.id,
        repositoryId: job.repositoryId,
        resourceType: PULLS,
        page: 1,
      },
      update: {},
    });
    if (checkpoint.completedAt) return this.maybeFinalize(sync.id);

    if (
      !repo ||
      !repo.isSelected ||
      repo.archivedAt ||
      repo.access.length === 0
    ) {
      await addWarning(this.prisma, sync.id, {
        code: 'REPOSITORY_SKIPPED',
        repositoryId: job.repositoryId,
        detail: 'not selected or no longer accessible',
      });
      return this.completeRepository(sync, job.repositoryId, {
        skippedResources: 1,
      });
    }

    const since =
      sync.syncType === 'INCREMENTAL' && repo.lastSyncedAt
        ? new Date(repo.lastSyncedAt.getTime() - INCREMENTAL_OVERLAP_MS)
        : null;
    const force = sync.syncType === 'MANUAL';

    let octokit;
    try {
      octokit = await this.clients.forAccount(
        job.workspaceId,
        sync.githubAccountId,
      );
    } catch (error) {
      throw classifyGitHubError(error);
    }

    let page = checkpoint.page ?? 1;
    try {
      for (;;) {
        if (
          await this.cancelIfRequested(
            await this.load(job.workspaceId, sync.id),
          )
        )
          return;
        const { data } = await octokit.rest.pulls.list({
          owner: repo.ownerLogin,
          repo: repo.name,
          state: 'all',
          // Initial/manual: oldest first, so page numbers stay stable as new PRs arrive.
          // Incremental: most recently updated first, stopping at the boundary.
          sort: since ? 'updated' : 'created',
          direction: since ? 'desc' : 'asc',
          per_page: PAGE_SIZE,
          page,
        });

        const delta: Progress = { prsDiscovered: data.length };
        let reachedBoundary = false;
        for (const summary of data) {
          if (since && new Date(summary.updated_at) < since) {
            reachedBoundary = true;
            break;
          }
          try {
            const r = await this.prSync.sync(
              octokit,
              {
                workspaceId: job.workspaceId,
                repositoryId: repo.id,
                owner: repo.ownerLogin,
                repo: repo.name,
              },
              summary.number,
              {
                force,
                knownUpdatedAt: summary.updated_at,
              },
            );
            if (r.skipped)
              delta.prsSkippedUnchanged = (delta.prsSkippedUnchanged ?? 0) + 1;
            else {
              delta.prsProcessed = (delta.prsProcessed ?? 0) + 1;
              delta.commitsProcessed =
                (delta.commitsProcessed ?? 0) + r.commits;
              delta.filesProcessed = (delta.filesProcessed ?? 0) + r.files;
              delta.reviewsProcessed =
                (delta.reviewsProcessed ?? 0) + r.reviews;
            }
            for (const w of r.warnings)
              await addWarning(this.prisma, sync.id, {
                code: w,
                repositoryId: repo.id,
                detail: `#${summary.number}`,
              });
          } catch (error) {
            const e = classifyGitHubError(error);
            if (e.retryable || e.kind === 'AUTH') throw e;
            // One inaccessible PR doesn't fail the repository: record it honestly.
            delta.failedResources = (delta.failedResources ?? 0) + 1;
            await addWarning(this.prisma, sync.id, {
              code: e.code,
              repositoryId: repo.id,
              detail: `#${summary.number}`,
            });
          }
        }

        page += 1;
        // Checkpoint only after the page's records are persisted.
        await this.prisma.syncCheckpoint.update({
          where: { id: checkpoint.id },
          data: { page, lastProcessedAt: new Date(), updatedSince: since },
        });
        await incrementProgress(this.prisma, sync.id, delta);
        if (reachedBoundary || data.length < PAGE_SIZE) break;
      }
    } catch (error) {
      const e = classifyGitHubError(error);
      if (e.kind === 'PERMISSION' || e.kind === 'NOT_FOUND') {
        await addWarning(this.prisma, sync.id, {
          code: e.code,
          repositoryId: repo.id,
          detail: 'repository inaccessible',
        });
        return this.completeRepository(sync, repo.id, { reposFailed: 1 });
      }
      throw e;
    }

    await this.prisma.repository.update({
      where: { id: repo.id },
      data: { lastSyncedAt: sync.startedAt ?? sync.createdAt },
    });
    return this.completeRepository(sync, repo.id, {});
  }

  private async completeRepository(
    sync: SyncJob,
    repositoryId: string,
    extra: Progress,
  ) {
    // Exactly-once transition: only the call that sets completedAt counts the repo done.
    const done = await this.prisma.syncCheckpoint.updateMany({
      where: {
        syncJobId: sync.id,
        repositoryId,
        resourceType: PULLS,
        completedAt: null,
      },
      data: { completedAt: new Date() },
    });
    if (done.count === 1)
      await incrementProgress(this.prisma, sync.id, { reposDone: 1, ...extra });
    await this.maybeFinalize(sync.id);
  }

  async maybeFinalize(syncJobId: string) {
    const sync = await this.prisma.syncJob.findUnique({
      where: { id: syncJobId },
    });
    if (!sync || sync.status !== 'RUNNING') return;
    const p = (sync.progress ?? {}) as Progress;
    if ((p.reposDone ?? 0) < (p.reposTotal ?? Infinity)) return;
    const partial =
      (p.reposFailed ?? 0) > 0 ||
      (p.failedResources ?? 0) > 0 ||
      (p.skippedResources ?? 0) > 0;
    const finalized = await this.prisma.syncJob.updateMany({
      where: { id: sync.id, status: 'RUNNING' },
      data: {
        status: partial ? 'PARTIAL' : 'COMPLETED',
        stage: 'DONE',
        completedAt: new Date(),
      },
    });
    if (finalized.count === 1) {
      this.logger.log('Sync finished', {
        syncJobId: sync.id,
        workspaceId: sync.workspaceId,
        status: partial ? 'PARTIAL' : 'COMPLETED',
      });
      await this.prisma.gitHubAccount.updateMany({
        where: { id: sync.githubAccountId },
        data: { lastValidatedAt: new Date() },
      });
      // Debounced per workspace: one regrouping after a burst of syncs.
      const bucket = Math.floor(Date.now() / 600_000);
      await this.achievementQueue.add(
        JobName.REFRESH_ACHIEVEMENTS,
        { v: 1, workspaceId: sync.workspaceId, requestId: null },
        { jobId: `achievements.${sync.workspaceId}.${bucket}`, delay: 60_000 },
      );
    }
  }

  // ----------------------------------------------------------- single PR

  /** Targeted refresh from a webhook or reconciliation: authoritative state from GitHub. */
  async runPullRequest(job: SyncPullRequestJob) {
    const repo = await this.prisma.repository.findFirst({
      where: {
        id: job.repositoryId,
        workspaceId: job.workspaceId,
        isSelected: true,
        archivedAt: null,
      },
      include: {
        access: {
          where: { githubAccountId: job.githubAccountId, revokedAt: null },
        },
      },
    });
    if (!repo || repo.access.length === 0) return { skipped: true };
    const account = await this.prisma.gitHubAccount.findFirst({
      where: { id: job.githubAccountId, workspaceId: job.workspaceId },
    });
    if (account?.status !== 'ACTIVE') return { skipped: true };
    const octokit = await this.clients.forAccount(
      job.workspaceId,
      job.githubAccountId,
    );
    try {
      return await this.prSync.sync(
        octokit,
        {
          workspaceId: job.workspaceId,
          repositoryId: repo.id,
          owner: repo.ownerLogin,
          repo: repo.name,
        },
        job.number,
        { force: true },
      );
    } catch (error) {
      const e = classifyGitHubError(error);
      if (e.kind === 'NOT_FOUND' || e.kind === 'PERMISSION')
        return { skipped: true, reason: e.code };
      throw e;
    }
  }

  // ------------------------------------------------------------ status

  async fail(syncJobId: string, errorCode: string) {
    await this.prisma.syncJob.updateMany({
      where: { id: syncJobId, status: { in: ['QUEUED', 'RUNNING'] } },
      data: {
        status: 'FAILED',
        stage: 'DONE',
        completedAt: new Date(),
        lastErrorCode: errorCode.slice(0, 100),
      },
    });
  }

  private async cancelIfRequested(sync: SyncJob | null): Promise<boolean> {
    if (!sync) return true;
    if (isTerminal(sync.status)) return true;
    if (!sync.cancelRequestedAt) return false;
    await this.prisma.syncJob.updateMany({
      where: { id: sync.id, status: { in: ['QUEUED', 'RUNNING'] } },
      data: { status: 'CANCELLED', stage: 'DONE', completedAt: new Date() },
    });
    return true;
  }

  private load(workspaceId: string, syncJobId: string) {
    return this.prisma.syncJob.findFirst({
      where: { id: syncJobId, workspaceId },
    });
  }
}

export const isTerminal = (status: string) =>
  ['COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED'].includes(status);
export { GitHubError };
