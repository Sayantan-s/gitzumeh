import { createHash } from 'node:crypto';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { PrismaService } from '../database/prisma.service.js';
import { isUniqueViolation } from '../database/prisma-errors.js';
import { JobName, QueueName, type WebhookJob } from '../queue/queues.js';

const HANDLED_EVENTS = new Set([
  'pull_request',
  'pull_request_review',
  'pull_request_review_comment',
  'installation',
  'installation_repositories',
  'repository',
  'ping',
]);

interface WebhookPayload {
  action?: unknown;
  installation?: { id?: unknown };
  repository?: { id?: unknown };
  pull_request?: { number?: unknown };
  number?: unknown;
}

const asBigInt = (v: unknown) =>
  typeof v === 'number' && Number.isSafeInteger(v) ? BigInt(v) : null;

/**
 * Persists a verified delivery and enqueues it (github-integration.md §9). Only the
 * fields needed to route the event are stored, plus a payload hash; the worker
 * fetches authoritative state from GitHub rather than trusting the body.
 */
@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(QueueName.GITHUB_WEBHOOKS)
    private readonly queue: Queue<WebhookJob>,
  ) {}

  async accept(
    deliveryId: string,
    eventName: string,
    rawBody: Buffer,
    payload: WebhookPayload,
  ): Promise<'queued' | 'duplicate' | 'ignored'> {
    const handled = HANDLED_EVENTS.has(eventName) && eventName !== 'ping';
    let event;
    try {
      event = await this.prisma.webhookEvent.create({
        data: {
          deliveryId,
          eventName,
          action:
            typeof payload.action === 'string'
              ? payload.action.slice(0, 64)
              : null,
          installationId: asBigInt(payload.installation?.id),
          repositoryGithubId: asBigInt(payload.repository?.id),
          pullRequestNumber:
            typeof payload.pull_request?.number === 'number'
              ? payload.pull_request.number
              : typeof payload.number === 'number'
                ? payload.number
                : null,
          payloadHash: createHash('sha256').update(rawBody).digest('hex'),
          status: handled ? 'RECEIVED' : 'IGNORED',
        },
      });
    } catch (e) {
      // At-least-once delivery: a redelivered id succeeds without repeating side effects.
      if (isUniqueViolation(e)) return 'duplicate';
      throw e;
    }
    if (!handled) return 'ignored';
    // Persisted first, enqueued second: if Redis is down the row stays RECEIVED and
    // maintenance enqueues it later, so an acknowledged delivery is never lost.
    await this.enqueue(event.id, deliveryId);
    return 'queued';
  }

  async enqueue(webhookEventId: string, deliveryId: string) {
    await this.queue.add(
      JobName.PROCESS_WEBHOOK,
      { v: 1, webhookEventId },
      { jobId: `webhook.${deliveryId}` },
    );
    await this.prisma.webhookEvent.updateMany({
      where: { id: webhookEventId, status: 'RECEIVED' },
      data: { status: 'QUEUED' },
    });
  }
}
