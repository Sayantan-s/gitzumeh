import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS } from '../redis/redis.module.js';
import { GitHubError } from './github-errors.js';

/**
 * Per-credential rate-limit state shared by every worker through Redis
 * (sync-engine.md §9). When one worker hits a limit, every worker using that
 * credential pauses until GitHub's reset instead of hot-looping.
 */
@Injectable()
export class RateLimitCoordinator {
  private readonly logger = new Logger(RateLimitCoordinator.name);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  private key(accountId: string) {
    return `devtrack:gh:rl:${accountId}`;
  }

  /** Throws RATE_LIMITED if the credential is paused. */
  async assertAvailable(accountId: string) {
    const pausedUntil = Number(
      await this.redis.hget(this.key(accountId), 'pausedUntil'),
    );
    if (pausedUntil && pausedUntil > Date.now()) {
      throw new GitHubError(
        'RATE_LIMITED',
        'GitHub credential is paused for rate limiting',
        429,
        new Date(pausedUntil),
      );
    }
  }

  async record(
    accountId: string,
    headers: Record<string, string | number | undefined>,
  ) {
    const remaining = headers['x-ratelimit-remaining'];
    const reset = headers['x-ratelimit-reset'];
    if (remaining === undefined) return;
    const fields: Record<string, string> = {
      remaining: String(remaining),
      reset: String(reset ?? ''),
      resource: String(headers['x-ratelimit-resource'] ?? 'core'),
      observedAt: String(Date.now()),
    };
    // Leave a small reserve for interactive calls; pause background work at the floor.
    if (Number(remaining) <= 25 && reset)
      fields.pausedUntil = String(Number(reset) * 1000);
    await this.redis
      .multi()
      .hset(this.key(accountId), fields)
      .expire(this.key(accountId), 24 * 3600)
      .exec();
  }

  async pause(accountId: string, until: Date, reason: string) {
    this.logger.warn('Pausing GitHub credential', {
      githubAccountId: accountId,
      until: until.toISOString(),
      reason,
    });
    await this.redis
      .multi()
      .hset(this.key(accountId), {
        pausedUntil: String(until.getTime()),
        pauseReason: reason,
      })
      .expire(this.key(accountId), 24 * 3600)
      .exec();
  }

  async state(accountId: string) {
    const s = await this.redis.hgetall(this.key(accountId));
    const pausedUntil = Number(s.pausedUntil);
    return {
      remaining: s.remaining !== undefined ? Number(s.remaining) : null,
      resetAt: s.reset ? new Date(Number(s.reset) * 1000).toISOString() : null,
      pausedUntil:
        pausedUntil > Date.now() ? new Date(pausedUntil).toISOString() : null,
    };
  }
}
