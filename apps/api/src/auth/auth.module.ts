import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { Redis } from 'ioredis';
import { AppConfig } from '../config/app-config.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { REDIS } from '../redis/redis.module.js';
import { OnboardingService } from '../users/onboarding.service.js';
import { UsersModule } from '../users/users.module.js';
import { BETTER_AUTH, createBetterAuth } from './better-auth.js';
import { SessionGuard } from './session.guard.js';

/**
 * Imported first among guard-registering modules: its global SessionGuard must run
 * before WorkspaceAccessGuard and the authorization guard.
 */
@Module({
  imports: [UsersModule],
  providers: [
    {
      provide: BETTER_AUTH,
      inject: [PrismaService, AppConfig, REDIS, OnboardingService],
      useFactory: (
        prisma: PrismaService,
        config: AppConfig,
        redis: Redis,
        onboarding: OnboardingService,
      ) =>
        createBetterAuth({
          prisma,
          config,
          redis,
          onUserCreated: (u) => onboarding.onUserCreated(u),
        }),
    },
    SessionGuard,
    { provide: APP_GUARD, useExisting: SessionGuard },
  ],
  exports: [BETTER_AUTH],
})
export class AuthModule {}
