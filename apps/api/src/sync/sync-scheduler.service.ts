import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { conflict, ErrorCode } from '../common/error-codes.js';
import { PrismaService } from '../database/prisma.service.js';
import { isUniqueViolation } from '../database/prisma-errors.js';
import type { SyncJob, SyncType } from '../generated/prisma/client.js';
import { JobName, QueueName, type SyncAccountJob } from '../queue/queues.js';

/** Creates the durable SyncJob row first, then enqueues it. Shared by the API and the reconciler. */
@Injectable()
export class SyncScheduler {
  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(QueueName.GITHUB_SYNC)
    private readonly queue: Queue<SyncAccountJob>,
  ) {}

  async create(input: {
    workspaceId: string;
    githubAccountId: string;
    syncType: SyncType;
    repositoryIds: string[];
    userId: string | null;
    requestId?: string | null;
    attempt?: number;
  }): Promise<SyncJob> {
    let job: SyncJob;
    try {
      // A partial unique index allows one QUEUED/RUNNING job per account.
      job = await this.prisma.syncJob.create({
        data: {
          workspaceId: input.workspaceId,
          githubAccountId: input.githubAccountId,
          syncType: input.syncType,
          repositoryIds: input.repositoryIds,
          requestedByUserId: input.userId,
          attempt: input.attempt ?? 1,
          progress: {},
        },
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        const running = await this.prisma.syncJob.findFirst({
          where: {
            githubAccountId: input.githubAccountId,
            status: { in: ['QUEUED', 'RUNNING'] },
          },
          select: { id: true },
        });
        throw conflict(
          'A sync is already running for this GitHub account.',
          ErrorCode.SYNC_ALREADY_RUNNING,
          { syncJobId: running?.id },
        );
      }
      throw e;
    }
    await this.enqueue(job, input.requestId);
    return job;
  }

  async enqueue(job: SyncJob, requestId?: string | null, suffix = '') {
    await this.queue.add(
      JobName.SYNC_ACCOUNT,
      {
        v: 1,
        workspaceId: job.workspaceId,
        githubAccountId: job.githubAccountId,
        syncJobId: job.id,
        requestedByUserId: job.requestedByUserId,
        requestId: requestId ?? null,
      },
      { jobId: `sync.${job.id}${suffix}` },
    );
  }
}
