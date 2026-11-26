import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';

if (existsSync('.env')) process.loadEnvFile('.env');
process.env.NODE_ENV = 'test';
process.env.BETTER_AUTH_SECRET ??= randomBytes(32).toString('hex');
process.env.TOKEN_ENCRYPTION_KEYS =
  process.env.TOKEN_ENCRYPTION_KEYS?.startsWith('v1:') &&
  process.env.TOKEN_ENCRYPTION_KEYS.length > 10
    ? process.env.TOKEN_ENCRYPTION_KEYS
    : `v1:${randomBytes(32).toString('base64')}`;
process.env.DATABASE_URL ??=
  'postgresql://devtrack:devtrack@localhost:5432/devtrack';
process.env.REDIS_URL ??= 'redis://localhost:6379';

export interface TestContext {
  app: INestApplication<App>;
  http: () => ReturnType<typeof request>;
  close: () => Promise<void>;
  get: <T>(token: unknown) => T;
}

/**
 * Boots the real AppModule against a fresh PostgreSQL schema with the real
 * migrations applied, configured exactly like main.ts (configureApp).
 */
export async function createTestApp(): Promise<TestContext> {
  const schema = `e2e_${randomBytes(6).toString('hex')}`;
  const url = new URL(process.env.DATABASE_URL!);
  url.searchParams.set('schema', schema);
  process.env.DATABASE_URL = url.toString();
  execFileSync(
    'node',
    ['../../node_modules/prisma/build/index.js', 'migrate', 'deploy'],
    { env: { ...process.env }, stdio: 'pipe' },
  );

  const { AppModule } = await import('../src/app.module.js');
  const { configureApp } = await import('../src/app.setup.js');
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>({
    bodyParser: false,
    rawBody: true,
  });
  configureApp(app);
  await app.init();

  const { PrismaService } = await import('../src/database/prisma.service.js');
  return {
    app,
    http: () => request(app.getHttpServer()),
    get: <T>(token: unknown) => app.get(token as never) as T,
    close: async () => {
      const prisma = app.get(PrismaService);
      await prisma.$executeRawUnsafe(
        `DROP SCHEMA IF EXISTS "${schema}" CASCADE`,
      );
      await app.close();
    },
  };
}

/** Signs a user up through Better Auth's real route and returns their session cookie. */
export async function signUp(
  ctx: TestContext,
  email: string,
  name = email.split('@')[0],
) {
  const res = await ctx
    .http()
    .post('/api/auth/sign-up/email')
    .set('Origin', 'http://localhost:3000')
    .send({ email, password: 'correct horse battery staple', name })
    .expect(200);
  const cookie = ([] as string[])
    .concat(res.headers['set-cookie'] ?? [])
    .map((c) => c.split(';')[0])
    .join('; ');
  const ws = await ctx
    .http()
    .get('/api/v1/workspaces')
    .set('Cookie', cookie)
    .expect(200);
  return {
    cookie,
    userId: res.body.user.id as string,
    workspaceId: ws.body.data[0].id as string,
  };
}

let seq = 1000;
/** Seeds a connected identity, a selected repository and a merged PR straight into the database. */
export async function seedGitHub(
  ctx: TestContext,
  workspaceId: string,
  connectedByUserId: string,
  opts: { githubUserId?: number; aiEnabled?: boolean } = {},
) {
  const { PrismaService } = await import('../src/database/prisma.service.js');
  const prisma = ctx.get<InstanceType<typeof PrismaService>>(PrismaService);
  const n = seq++;
  const githubUserId = BigInt(opts.githubUserId ?? 500_000 + n);
  const account = await prisma.gitHubAccount.create({
    data: { workspaceId, connectedByUserId, githubUserId, login: `dev${n}` },
  });
  const repo = await prisma.repository.create({
    data: {
      workspaceId,
      githubRepositoryId: BigInt(900_000 + n),
      ownerLogin: 'acme',
      name: `repo${n}`,
      fullName: `acme/repo${n}`,
      htmlUrl: `https://github.com/acme/repo${n}`,
      isSelected: true,
      aiAnalysisEnabled: opts.aiEnabled ?? false,
    },
  });
  await prisma.repositoryAccess.create({
    data: { workspaceId, repositoryId: repo.id, githubAccountId: account.id },
  });
  const pr = await prisma.pullRequest.create({
    data: {
      workspaceId,
      repositoryId: repo.id,
      githubPullRequestId: BigInt(700_000 + n),
      number: 1,
      title: 'Add caching',
      state: 'CLOSED',
      isMerged: true,
      authorGithubUserId: githubUserId,
      authorLogin: account.login,
      createdAtGithub: new Date('2026-03-01T10:00:00Z'),
      updatedAtGithub: new Date('2026-03-02T10:00:00Z'),
      mergedAtGithub: new Date('2026-03-02T10:00:00Z'),
      closedAtGithub: new Date('2026-03-02T10:00:00Z'),
      htmlUrl: `https://github.com/acme/repo${n}/pull/1`,
    },
  });
  return { prisma, account, repo, pr };
}
