import {
  InjectQueue,
  OnWorkerEvent,
  Processor,
  WorkerHost,
} from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { PrismaService } from '../database/prisma.service.js';
import type { WebhookEvent } from '../generated/prisma/client.js';
import { GitHubConnectService } from '../github/github-connect.service.js';
import {
  JobName,
  QueueName,
  type SyncPullRequestJob,
  type WebhookJob,
} from '../queue/queues.js';
import { recordDeadLetter, sanitizeCode } from './job-failure.js';

/**
 * Turns a verified delivery into targeted refreshes. The webhook body is never
 * treated as canonical: PR events enqueue a fetch of the PR's current state, and
 * installation/repository events trigger a fresh discovery.
 */
@Processor(QueueName.GITHUB_WEBHOOKS, { concurrency: 8 })
export class WebhookProcessor extends WorkerHost {
  private readonly logger = new Logger(WebhookProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly connect: GitHubConnectService,
    @InjectQueue(QueueName.GITHUB_SYNC)
    private readonly syncQueue: Queue<SyncPullRequestJob>,
  ) {
    super();
  }

  async process(job: Job<WebhookJob>) {
    const event = await this.prisma.webhookEvent.findUnique({
      where: { id: job.data.webhookEventId },
    });
    if (!event || event.status === 'PROCESSED' || event.status === 'IGNORED')
      return;
    const outcome = await this.route(event);
    await this.prisma.webhookEvent.update({
      where: { id: event.id },
      data: { status: outcome, processedAt: new Date() },
    });
    return outcome;
  }

  private async route(event: WebhookEvent): Promise<'PROCESSED' | 'IGNORED'> {
    switch (event.eventName) {
      case 'pull_request':
      case 'pull_request_review':
      case 'pull_request_review_comment':
        return this.refreshPullRequest(event);
      case 'installation':
        return this.installationChanged(event);
      case 'installation_repositories':
      case 'repository':
        return this.rediscover(event);
      default:
        return 'IGNORED';
    }
  }

  private async refreshPullRequest(event: WebhookEvent) {
    if (!event.repositoryGithubId || !event.pullRequestNumber) return 'IGNORED';
    // The same GitHub repository can be selected in several workspaces.
    const repos = await this.prisma.repository.findMany({
      where: {
        githubRepositoryId: event.repositoryGithubId,
        isSelected: true,
        archivedAt: null,
        workspace: { archivedAt: null },
      },
      include: {
        access: {
          where: { revokedAt: null, githubAccount: { status: 'ACTIVE' } },
          select: { githubAccountId: true },
          take: 1,
        },
      },
    });
    let queued = 0;
    for (const repo of repos) {
      const githubAccountId = repo.access[0]?.githubAccountId;
      if (!githubAccountId) continue;
      await this.syncQueue.add(
        JobName.SYNC_PULL_REQUEST,
        {
          v: 1,
          workspaceId: repo.workspaceId,
          repositoryId: repo.id,
          githubAccountId,
          number: event.pullRequestNumber,
          syncJobId: null,
        },
        // Collapse bursts (synchronize, review, edit) for one PR within a short window.
        {
          jobId: `pr.${repo.id}.${event.pullRequestNumber}.${Math.floor(Date.now() / 30_000)}`,
          delay: 5_000,
        },
      );
      queued++;
    }
    return queued > 0 ? 'PROCESSED' : 'IGNORED';
  }

  private async installationChanged(event: WebhookEvent) {
    if (!event.installationId) return 'IGNORED';
    const now = new Date();
    if (event.action === 'deleted') {
      await this.prisma.gitHubInstallation.updateMany({
        where: { githubInstallationId: event.installationId },
        data: { deletedAt: now },
      });
      await this.prisma.repositoryAccess.updateMany({
        where: { githubInstallationId: event.installationId, revokedAt: null },
        data: { revokedAt: now },
      });
      return 'PROCESSED';
    }
    if (event.action === 'suspend') {
      await this.prisma.gitHubInstallation.updateMany({
        where: { githubInstallationId: event.installationId },
        data: { suspendedAt: now },
      });
      return 'PROCESSED';
    }
    if (event.action === 'unsuspend') {
      await this.prisma.gitHubInstallation.updateMany({
        where: { githubInstallationId: event.installationId },
        data: { suspendedAt: null },
      });
    }
    return this.rediscover(event);
  }

  /** Re-run discovery for every active account that reaches the installation or repository. */
  private async rediscover(event: WebhookEvent) {
    const accounts = await this.prisma.repositoryAccess.findMany({
      where: {
        githubAccount: { status: 'ACTIVE' },
        OR: [
          ...(event.installationId
            ? [{ githubInstallationId: event.installationId }]
            : []),
          ...(event.repositoryGithubId
            ? [{ repository: { githubRepositoryId: event.repositoryGithubId } }]
            : []),
        ],
      },
      select: { workspaceId: true, githubAccountId: true },
      distinct: ['githubAccountId'],
    });
    for (const a of accounts)
      await this.connect.enqueueDiscovery(a.workspaceId, a.githubAccountId);
    return accounts.length > 0 ? 'PROCESSED' : 'IGNORED';
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job<WebhookJob> | undefined, error: Error) {
    await recordDeadLetter(this.prisma, job, error);
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      await this.prisma.webhookEvent.updateMany({
        where: { id: job.data.webhookEventId },
        data: { status: 'FAILED', errorCode: sanitizeCode(error) },
      });
    }
  }
}
