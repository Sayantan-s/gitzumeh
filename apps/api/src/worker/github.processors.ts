import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PrismaService } from '../database/prisma.service.js';
import { GitHubCredentialsService } from '../github/github-credentials.service.js';
import { RepositoryDiscoveryService } from '../github/repository-discovery.service.js';
import {
  JobName,
  QueueName,
  type DiscoverRepositoriesJob,
  type SyncAccountJob,
  type SyncPullRequestJob,
  type SyncRepositoryJob,
} from '../queue/queues.js';
import { SyncRunner } from '../sync/sync-runner.service.js';
import {
  handleJobError,
  recordDeadLetter,
  sanitizeCode,
} from './job-failure.js';

@Processor(QueueName.GITHUB_DISCOVERY, { concurrency: 4 })
export class DiscoveryProcessor extends WorkerHost {
  constructor(
    private readonly discovery: RepositoryDiscoveryService,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  async process(job: Job<DiscoverRepositoriesJob>, token?: string) {
    try {
      return await this.discovery.discover(
        job.data.workspaceId,
        job.data.githubAccountId,
      );
    } catch (error) {
      return handleJobError(job, token, error);
    }
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job | undefined, error: Error) {
    await recordDeadLetter(this.prisma, job, error);
  }
}

@Processor(QueueName.GITHUB_SYNC, { concurrency: 6 })
export class SyncProcessor extends WorkerHost {
  private readonly logger = new Logger(SyncProcessor.name);

  constructor(
    private readonly runner: SyncRunner,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  async process(job: Job, token?: string) {
    try {
      switch (job.name) {
        case JobName.SYNC_ACCOUNT:
          return await this.runner.runAccount(job.data as SyncAccountJob);
        case JobName.SYNC_REPOSITORY:
          return await this.runner.runRepository(job.data as SyncRepositoryJob);
        case JobName.SYNC_PULL_REQUEST:
          return await this.runner.runPullRequest(
            job.data as SyncPullRequestJob,
          );
        default:
          this.logger.warn('Unknown sync job', { name: job.name });
      }
    } catch (error) {
      return handleJobError(job, token, error);
    }
  }

  /** A permanently failed account or repo job fails its SyncJob honestly. */
  @OnWorkerEvent('failed')
  async onFailed(job: Job | undefined, error: Error) {
    await recordDeadLetter(this.prisma, job, error);
    if (
      !job ||
      (job.attemptsMade < (job.opts.attempts ?? 1) &&
        error.name !== 'UnrecoverableError')
    )
      return;
    const syncJobId = (job.data as { syncJobId?: string }).syncJobId;
    if (!syncJobId) return;
    const code = sanitizeCode(error);
    if (job.name === JobName.SYNC_ACCOUNT) {
      await this.runner.fail(syncJobId, code);
    } else if (job.name === JobName.SYNC_REPOSITORY) {
      // One repo failing makes the sync PARTIAL, not FAILED.
      const { repositoryId } = job.data as SyncRepositoryJob;
      const done = await this.prisma.syncCheckpoint.updateMany({
        where: {
          syncJobId,
          repositoryId,
          resourceType: 'pulls',
          completedAt: null,
        },
        data: { completedAt: new Date() },
      });
      if (done.count === 1) {
        await this.prisma.$executeRaw`
          UPDATE "SyncJob" SET progress = COALESCE(progress, '{}'::jsonb)
            || jsonb_build_object('reposDone', COALESCE((progress->>'reposDone')::int, 0) + 1, 'reposFailed', COALESCE((progress->>'reposFailed')::int, 0) + 1),
            "lastErrorCode" = ${code}
          WHERE id = ${syncJobId}`;
        await this.runner.maybeFinalize(syncJobId);
      }
    }
  }
}

export { GitHubCredentialsService };
