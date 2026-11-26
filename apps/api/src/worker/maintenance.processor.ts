import {
  getQueueToken,
  InjectQueue,
  Processor,
  WorkerHost,
} from '@nestjs/bullmq';
import { Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { Job, Queue } from 'bullmq';
import { PrismaService } from '../database/prisma.service.js';
import {
  ALL_QUEUES,
  JobName,
  QueueName,
  type SyncRepositoryJob,
} from '../queue/queues.js';
import { SyncScheduler } from '../sync/sync-scheduler.service.js';
import { conflictCode } from './maintenance.util.js';

const STALE_HEARTBEAT_MS = 30 * 60_000;
const MAX_SYNC_AGE_MS = 48 * 3600_000;
const RECONCILE_INTERVAL_MS = 6 * 3600_000;

/**
 * Operational recovery (sync-engine.md §15): stale RUNNING jobs, database jobs not in
 * the queue, periodic reconciliation for missed webhooks, and retention purges.
 * Schedules are BullMQ job schedulers, which Redis deduplicates, so several worker
 * instances still run each schedule once.
 */
@Processor(QueueName.MAINTENANCE, { concurrency: 1 })
export class MaintenanceProcessor
  extends WorkerHost
  implements OnApplicationBootstrap
{
  private readonly logger = new Logger(MaintenanceProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduler: SyncScheduler,
    @InjectQueue(QueueName.MAINTENANCE) private readonly maintenance: Queue,
    @InjectQueue(QueueName.GITHUB_SYNC) private readonly syncQueue: Queue,
    @InjectQueue(QueueName.GITHUB_WEBHOOKS)
    private readonly webhookQueue: Queue,
    private readonly moduleRef: ModuleRef,
  ) {
    super();
  }

  async onApplicationBootstrap() {
    await this.maintenance.upsertJobScheduler(
      'recover-stale-syncs',
      { every: 10 * 60_000 },
      { name: JobName.RECOVER_STALE_SYNCS },
    );
    await this.maintenance.upsertJobScheduler(
      'reconcile-accounts',
      { every: RECONCILE_INTERVAL_MS },
      { name: JobName.RECONCILE_ACCOUNTS },
    );
    await this.maintenance.upsertJobScheduler(
      'purge-expired',
      { pattern: '17 3 * * *', tz: 'UTC' },
      { name: JobName.PURGE_EXPIRED },
    );
    await this.maintenance.upsertJobScheduler(
      'queue-health',
      { every: 5 * 60_000 },
      { name: JobName.QUEUE_HEALTH },
    );
  }

  async process(job: Job) {
    switch (job.name) {
      case JobName.RECOVER_STALE_SYNCS:
        return this.recoverStaleSyncs();
      case JobName.RECONCILE_ACCOUNTS:
        return this.reconcile();
      case JobName.PURGE_EXPIRED:
        return this.purge();
      case JobName.QUEUE_HEALTH:
        return this.queueHealth();
      default:
        return undefined;
    }
  }

  private async recoverStaleSyncs() {
    const now = Date.now();
    const tooOld = await this.prisma.syncJob.updateMany({
      where: {
        status: { in: ['QUEUED', 'RUNNING'] },
        createdAt: { lt: new Date(now - MAX_SYNC_AGE_MS) },
      },
      data: {
        status: 'FAILED',
        stage: 'DONE',
        completedAt: new Date(),
        lastErrorCode: 'SYNC_STALE_TIMEOUT',
      },
    });

    // QUEUED in the database but missing from the queue: enqueue again.
    const queued = await this.prisma.syncJob.findMany({
      where: {
        status: 'QUEUED',
        createdAt: { lt: new Date(now - 15 * 60_000) },
      },
      take: 100,
    });
    let requeued = 0;
    for (const s of queued) {
      const job = await this.syncQueue.getJob(`sync.${s.id}`);
      if (!job || (await job.isFailed()) || (await job.isCompleted())) {
        await this.scheduler.enqueue(s, null, `.recover.${now}`);
        requeued++;
      }
    }

    // RUNNING with no heartbeat: re-enqueue unfinished repositories from their checkpoints.
    const stale = await this.prisma.syncJob.findMany({
      where: {
        status: 'RUNNING',
        OR: [
          { heartbeatAt: { lt: new Date(now - STALE_HEARTBEAT_MS) } },
          {
            heartbeatAt: null,
            startedAt: { lt: new Date(now - STALE_HEARTBEAT_MS) },
          },
        ],
      },
      include: {
        checkpoints: {
          where: { completedAt: null },
          select: { repositoryId: true },
        },
      },
      take: 50,
    });
    for (const s of stale) {
      if (s.checkpoints.length === 0) {
        await this.scheduler.enqueue(s, null, `.recover.${now}`);
        continue;
      }
      await this.syncQueue.addBulk(
        s.checkpoints.map((c) => ({
          name: JobName.SYNC_REPOSITORY,
          data: {
            v: 1,
            workspaceId: s.workspaceId,
            syncJobId: s.id,
            repositoryId: c.repositoryId,
          } satisfies SyncRepositoryJob,
          opts: { jobId: `sync.${s.id}.repo.${c.repositoryId}.recover.${now}` },
        })),
      );
      await this.prisma.syncJob.update({
        where: { id: s.id },
        data: { heartbeatAt: new Date() },
      });
    }
    // Webhook deliveries persisted but never enqueued (Redis was unavailable).
    const pendingWebhooks = await this.prisma.webhookEvent.findMany({
      where: {
        status: 'RECEIVED',
        receivedAt: { lt: new Date(now - 2 * 60_000) },
      },
      take: 500,
    });
    for (const w of pendingWebhooks) {
      await this.webhookQueue.add(
        JobName.PROCESS_WEBHOOK,
        { v: 1, webhookEventId: w.id },
        { jobId: `webhook.${w.deliveryId}.recover.${now}` },
      );
      await this.prisma.webhookEvent.update({
        where: { id: w.id },
        data: { status: 'QUEUED' },
      });
    }

    const result = {
      failedTooOld: tooOld.count,
      requeued,
      recovered: stale.length,
      webhooks: pendingWebhooks.length,
    };
    if (
      result.failedTooOld ||
      result.requeued ||
      result.recovered ||
      result.webhooks
    )
      this.logger.warn('Recovered sync jobs', result);
    return result;
  }

  /** Webhooks alone are not a source of truth: periodically sync recent changes. */
  private async reconcile() {
    const accounts = await this.prisma.gitHubAccount.findMany({
      where: {
        status: 'ACTIVE',
        workspace: { archivedAt: null },
        repositoryAccess: {
          some: { revokedAt: null, repository: { isSelected: true } },
        },
        syncJobs: { none: { status: { in: ['QUEUED', 'RUNNING'] } } },
      },
      select: { id: true, workspaceId: true },
    });
    let created = 0;
    for (const a of accounts) {
      try {
        await this.scheduler.create({
          workspaceId: a.workspaceId,
          githubAccountId: a.id,
          syncType: 'INCREMENTAL',
          repositoryIds: [],
          userId: null,
        });
        created++;
      } catch (e) {
        if (!conflictCode(e)) throw e;
      }
    }
    this.logger.log('Reconciliation scheduled', { accounts: created });
    return { created };
  }

  private async purge() {
    const now = Date.now();
    const day = 24 * 3600_000;
    const [states, webhooks, invitations, deadLetters] = await Promise.all([
      this.prisma.oAuthState.deleteMany({
        where: { expiresAt: { lt: new Date(now - day) } },
      }),
      this.prisma.webhookEvent.deleteMany({
        where: { receivedAt: { lt: new Date(now - 30 * day) } },
      }),
      this.prisma.invitation.deleteMany({
        where: {
          expiresAt: { lt: new Date(now - 30 * day) },
          acceptedAt: null,
        },
      }),
      this.prisma.deadLetter.deleteMany({
        where: { createdAt: { lt: new Date(now - 90 * day) } },
      }),
    ]);
    const result = {
      states: states.count,
      webhooks: webhooks.count,
      invitations: invitations.count,
      deadLetters: deadLetters.count,
    };
    this.logger.log('Purged expired records', result);
    return result;
  }

  private async queueHealth() {
    const counts: Record<string, Record<string, number>> = {};
    for (const name of ALL_QUEUES) {
      const q = this.moduleRef.get<Queue>(getQueueToken(name), {
        strict: false,
      });
      counts[name] = await q.getJobCounts(
        'waiting',
        'active',
        'delayed',
        'failed',
      );
    }
    const backlog = Object.entries(counts).filter(
      ([, c]) => (c.waiting ?? 0) > 1000 || (c.failed ?? 0) > 100,
    );
    if (backlog.length)
      this.logger.warn('Queue backlog or failures above threshold', {
        queues: Object.fromEntries(backlog),
      });
    const stuck = await this.prisma.syncJob.count({
      where: {
        status: 'RUNNING',
        heartbeatAt: { lt: new Date(Date.now() - STALE_HEARTBEAT_MS) },
      },
    });
    this.logger.log('Queue health', { counts, stuckSyncJobs: stuck });
    return { counts, stuckSyncJobs: stuck };
  }
}
