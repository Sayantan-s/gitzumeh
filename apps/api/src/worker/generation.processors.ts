import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { AchievementGenerator } from '../achievements/achievement-generator.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { JournalGenerator } from '../journal/journal-generator.service.js';
import { PrivacyWorker } from '../privacy/privacy-worker.service.js';
import {
  JobName,
  QueueName,
  type AchievementRefreshJob,
  type JournalJob,
  type PrivacyJob,
  type ResumeJob,
} from '../queue/queues.js';
import { ResumeGenerator } from '../resume/resume-generator.service.js';
import { recordDeadLetter, sanitizeCode } from './job-failure.js';

const exhausted = (job: Job | undefined) =>
  !!job && job.attemptsMade >= (job.opts.attempts ?? 1);

@Processor(QueueName.ACHIEVEMENT, { concurrency: 2 })
export class AchievementProcessor extends WorkerHost {
  constructor(
    private readonly generator: AchievementGenerator,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  process(job: Job<AchievementRefreshJob>) {
    return this.generator.refresh(job.data.workspaceId);
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job | undefined, error: Error) {
    await recordDeadLetter(this.prisma, job, error);
  }
}

@Processor(QueueName.JOURNAL, { concurrency: 2 })
export class JournalProcessor extends WorkerHost {
  constructor(
    private readonly generator: JournalGenerator,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  process(job: Job<JournalJob>) {
    return this.generator.generate(job.data.workspaceId, job.data.summaryId);
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job<JournalJob> | undefined, error: Error) {
    await recordDeadLetter(this.prisma, job, error);
    if (exhausted(job))
      await this.prisma.workSummary.updateMany({
        where: { id: job!.data.summaryId },
        data: { status: 'FAILED', errorCode: sanitizeCode(error) },
      });
  }
}

@Processor(QueueName.RESUME, { concurrency: 2 })
export class ResumeProcessor extends WorkerHost {
  constructor(
    private readonly generator: ResumeGenerator,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  process(job: Job<ResumeJob & { achievementIds?: string[] }>) {
    return this.generator.generate(
      job.data.workspaceId,
      job.data.resumeId,
      job.data.achievementIds ?? null,
    );
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job<ResumeJob> | undefined, error: Error) {
    await recordDeadLetter(this.prisma, job, error);
    if (exhausted(job))
      await this.prisma.resumeDocument.updateMany({
        where: { id: job!.data.resumeId },
        data: { status: 'FAILED', errorCode: sanitizeCode(error) },
      });
  }
}

@Processor(QueueName.PRIVACY, { concurrency: 1 })
export class PrivacyProcessor extends WorkerHost {
  constructor(
    private readonly privacy: PrivacyWorker,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  process(job: Job<PrivacyJob>) {
    return job.name === JobName.EXPORT_DATA
      ? this.privacy.export(job.data.workspaceId, job.data.privacyRequestId)
      : this.privacy.delete(job.data.workspaceId, job.data.privacyRequestId);
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job<PrivacyJob> | undefined, error: Error) {
    await recordDeadLetter(this.prisma, job, error);
    if (exhausted(job))
      await this.prisma.privacyRequest.updateMany({
        where: { id: job!.data.privacyRequestId },
        data: { status: 'FAILED', errorCode: sanitizeCode(error) },
      });
  }
}
