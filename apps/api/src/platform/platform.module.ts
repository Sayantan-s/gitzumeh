import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { IdempotencyModule } from '@nestjs/idempotency';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { Request } from 'express';
import { AppConfig } from '../config/app-config.service.js';
import { RedisIdempotencyStore } from './redis-idempotency.store.js';
import { RedisThrottlerStorage } from './redis-throttler.storage.js';

@Module({
  providers: [RedisThrottlerStorage],
  exports: [RedisThrottlerStorage],
})
class ThrottlerStorageModule {}

/**
 * Rate limiting and idempotency. Imported after AuthModule so `request.user` is set
 * when the throttler picks its tracker (per user, else per IP) and when
 * idempotency keys are scoped per user.
 */
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      imports: [ThrottlerStorageModule],
      inject: [AppConfig, RedisThrottlerStorage],
      useFactory: (config: AppConfig, storage: RedisThrottlerStorage) => ({
        throttlers: [
          { name: 'default', ttl: 60_000, limit: config.get('THROTTLE_LIMIT') },
        ],
        storage,
        getTracker: (req: Record<string, unknown>) => {
          const r = req as unknown as Request;
          return r.user ? `user:${r.user.id}` : `ip:${r.ip}`;
        },
      }),
    }),
    IdempotencyModule.forRoot({
      scope: (req: { user?: { id: string } | null }) => req.user?.id,
      ttl: '24h',
    }),
  ],
  providers: [
    RedisIdempotencyStore,
    ThrottlerGuard,
    { provide: APP_GUARD, useExisting: ThrottlerGuard },
  ],
})
export class PlatformModule {}
