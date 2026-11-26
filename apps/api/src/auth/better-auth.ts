import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import type { Redis } from 'ioredis';
import type { AppConfig } from '../config/app-config.service.js';
import type { PrismaService } from '../database/prisma.service.js';

export interface BetterAuthDeps {
  prisma: PrismaService;
  config: AppConfig;
  redis: Redis;
  onUserCreated: (user: {
    id: string;
    name: string;
    email: string;
    image?: string | null;
  }) => Promise<void>;
}

/**
 * Better Auth is the only authentication and session authority. NestJS never issues
 * or parses sessions itself; it asks `auth.api.getSession()`.
 */
export function createBetterAuth({
  prisma,
  config,
  redis,
  onUserCreated,
}: BetterAuthDeps) {
  const production = config.isProduction;
  return betterAuth({
    appName: 'DevTrack',
    secret: config.get('BETTER_AUTH_SECRET'),
    baseURL: config.get('BETTER_AUTH_URL'),
    basePath: '/api/auth',
    trustedOrigins: config.get('WEB_ORIGIN'),
    database: prismaAdapter(prisma, { provider: 'postgresql' }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 256,
      autoSignIn: true,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // refresh daily
      storeSessionInDatabase: true,
    },
    // Redis backs rate limiting (shared across instances). Sessions stay in Postgres.
    secondaryStorage: {
      get: (key) => redis.get(`ba:${key}`),
      getAndDelete: (key) => redis.getdel(`ba:${key}`),
      increment: async (key, ttl) => {
        const k = `ba:${key}`;
        const [[, value]] = (await redis.multi().incr(k).exec()) as [
          [Error | null, number],
        ];
        if (value === 1) await redis.expire(k, ttl);
        return value;
      },
      set: async (key, value, ttl) => {
        if (ttl) await redis.set(`ba:${key}`, value, 'EX', ttl);
        else await redis.set(`ba:${key}`, value);
      },
      delete: async (key) => {
        await redis.del(`ba:${key}`);
      },
    },
    rateLimit: {
      enabled: config.get('NODE_ENV') !== 'test',
      storage: 'secondary-storage',
      window: 60,
      max: 100,
      customRules: {
        '/sign-in/email': { window: 60, max: 10 },
        '/sign-up/email': { window: 60, max: 5 },
        '/forget-password': { window: 300, max: 3 },
        '/request-password-reset': { window: 300, max: 3 },
      },
    },
    advanced: {
      useSecureCookies: production,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        secure: production,
      },
      ipAddress: { ipAddressHeaders: ['x-forwarded-for'] },
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await onUserCreated(user);
          },
        },
      },
    },
  });
}

export type BetterAuth = ReturnType<typeof createBetterAuth>;
export const BETTER_AUTH = Symbol('BETTER_AUTH');
