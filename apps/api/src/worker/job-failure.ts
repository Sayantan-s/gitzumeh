import { Logger } from '@nestjs/common';
import { DelayedError, UnrecoverableError, type Job } from 'bullmq';
import type { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { classifyGitHubError, GitHubError } from '../github/github-errors.js';

const logger = new Logger('JobFailure');

/**
 * Maps a processor error to BullMQ's retry semantics (sync-engine.md §10):
 * rate limits wait until GitHub's reset without consuming an attempt, auth and
 * permanent errors stop retrying, transient errors back off and retry.
 */
export async function handleJobError(
  job: Job,
  token: string | undefined,
  error: unknown,
): Promise<never> {
  const isGitHub =
    error instanceof GitHubError ||
    (typeof error === 'object' && error !== null && 'status' in error);
  if (!isGitHub) throw error;
  const e = classifyGitHubError(error);
  if (e.kind === 'RATE_LIMITED' && e.retryAt && token) {
    const at =
      Math.max(e.retryAt.getTime(), Date.now() + 1000) +
      Math.floor(Math.random() * 5000);
    logger.warn('Delaying job for GitHub rate limit', {
      queue: job.queueName,
      jobId: job.id,
      until: new Date(at).toISOString(),
    });
    await job.moveToDelayed(at, token);
    throw new DelayedError();
  }
  if (
    e.kind === 'AUTH' ||
    e.kind === 'PERMISSION' ||
    e.kind === 'NOT_FOUND' ||
    e.kind === 'INVALID'
  ) {
    throw new UnrecoverableError(e.code);
  }
  throw e;
}

/** Keeps permanently failed jobs reviewable in PostgreSQL, not only in Redis. */
export async function recordDeadLetter(
  prisma: PrismaService,
  job: Job | undefined,
  error: Error,
) {
  if (!job) return;
  const exhausted =
    error instanceof UnrecoverableError ||
    job.attemptsMade >= (job.opts.attempts ?? 1);
  if (!exhausted) return;
  const data = (job.data ?? {}) as Record<string, unknown>;
  await prisma.deadLetter
    .create({
      data: {
        workspaceId:
          typeof data.workspaceId === 'string' ? data.workspaceId : null,
        queue: job.queueName,
        jobName: job.name,
        jobId: job.id ?? null,
        payload: data as Prisma.InputJsonValue, // ids only: payloads never carry tokens or code
        errorCode: sanitizeCode(error),
        attempts: job.attemptsMade,
      },
    })
    .catch((e) =>
      logger.error('Failed to record dead letter', { error: String(e) }),
    );
}

export function sanitizeCode(error: unknown): string {
  if (error instanceof GitHubError) return error.code;
  const message = error instanceof Error ? error.message : String(error);
  return /^[A-Z0-9_]{3,80}$/.test(message)
    ? message
    : error instanceof Error
      ? error.name.slice(0, 80)
      : 'UNKNOWN';
}
