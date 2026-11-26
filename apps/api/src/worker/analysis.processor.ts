import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { PrAnalyzer } from '../code-analysis/pr-analyzer.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { QueueName, type AnalyzePullRequestJob } from '../queue/queues.js';
import { recordDeadLetter } from './job-failure.js';

@Processor(QueueName.CODE_ANALYSIS, { concurrency: 3 })
export class AnalysisProcessor extends WorkerHost {
  constructor(
    private readonly analyzer: PrAnalyzer,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  async process(job: Job<AnalyzePullRequestJob>) {
    const attempts = job.opts.attempts ?? 1;
    await this.analyzer.run(
      job.data,
      job.attemptsMade + 1,
      job.attemptsMade + 1 >= attempts,
    );
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job<AnalyzePullRequestJob> | undefined, error: Error) {
    await recordDeadLetter(this.prisma, job, error);
  }
}
