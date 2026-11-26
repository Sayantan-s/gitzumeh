import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import {
  createTestApp,
  seedGitHub,
  signUp,
  type TestContext,
} from './harness.js';
import { AnalysisScheduler } from '../src/code-analysis/analysis-scheduler.service.js';
import { ActivityRecorder } from '../src/activity/activity-recorder.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { GitHubClientFactory } from '../src/github/github-client.factory.js';
import { GitHubError } from '../src/github/github-errors.js';
import { RepositoryDiscoveryService } from '../src/github/repository-discovery.service.js';
import { SummaryStaleMarker } from '../src/journal/stale-marker.service.js';
import { QueueName } from '../src/queue/queues.js';
import { PullRequestSyncService } from '../src/sync/pull-request-sync.service.js';
import { SyncRunner } from '../src/sync/sync-runner.service.js';

/** A fake GitHub with 120 PRs (3 pages of 50) authored by one identity. */
function fakeOctokit(authorId: number, opts: { failOnPage?: number } = {}) {
  const prs = Array.from({ length: 120 }, (_, i) => ({
    number: i + 1,
    updated_at: new Date(Date.UTC(2026, 0, 1 + (i % 28))).toISOString(),
  }));
  let failed = false;
  const calls = { list: 0, get: 0 };
  const rest = {
    pulls: {
      list: async ({ page }: { page: number }) => {
        calls.list++;
        if (opts.failOnPage === page && !failed) {
          failed = true;
          throw new GitHubError('TRANSIENT', 'boom', 502);
        }
        return { data: prs.slice((page - 1) * 50, page * 50) };
      },
      get: async ({ pull_number }: { pull_number: number }) => {
        calls.get++;
        const created = new Date(Date.UTC(2026, 0, 1 + (pull_number % 28), 10));
        return {
          data: {
            id: 10_000 + pull_number,
            node_id: `n${pull_number}`,
            title: `PR ${pull_number}`,
            body: null,
            state: 'closed',
            draft: false,
            merged_at: created.toISOString(),
            user: { id: authorId, login: 'dev' },
            base: { ref: 'main' },
            head: { ref: `f${pull_number}` },
            created_at: created.toISOString(),
            updated_at: prs[pull_number - 1].updated_at,
            closed_at: created.toISOString(),
            additions: 3,
            deletions: 1,
            changed_files: 1,
            commits: 1,
            html_url: `https://github.com/acme/r/pull/${pull_number}`,
          },
        };
      },
      listCommits: 'listCommits',
      listFiles: 'listFiles',
      listReviews: 'listReviews',
    },
  };
  const pageData = (route: string, pull_number: number) =>
    route === 'listCommits'
      ? [
          {
            sha: `sha${pull_number}`,
            commit: {
              message: 'm',
              author: {
                name: 'd',
                email: 'd@x',
                date: new Date(Date.UTC(2026, 0, 2)).toISOString(),
              },
              committer: { date: new Date().toISOString() },
            },
            author: { id: authorId, login: 'dev' },
            committer: { id: authorId },
            html_url: 'u',
          },
        ]
      : route === 'listFiles'
        ? [
            {
              filename: 'src/a.ts',
              status: 'modified',
              additions: 3,
              deletions: 1,
              changes: 4,
              patch: '@@ -1 +1 @@\n-a\n+b',
            },
          ]
        : [
            {
              id: 50_000 + pull_number,
              user: { id: 42, login: 'reviewer' },
              state: 'APPROVED',
              body: '',
              submitted_at: new Date().toISOString(),
              html_url: 'u',
            },
          ];
  const paginate = Object.assign(
    async (route: string, p: { pull_number: number }) =>
      pageData(route, p.pull_number),
    {
      iterator: (route: string, p: { pull_number: number }) =>
        (async function* () {
          yield { data: pageData(route, p.pull_number) };
        })(),
    },
  );
  return { octokit: { rest, paginate } as never, calls };
}

describe('Sync (e2e)', () => {
  let ctx: TestContext;
  let user: Awaited<ReturnType<typeof signUp>>;
  let seeded: Awaited<ReturnType<typeof seedGitHub>>;

  beforeAll(async () => {
    ctx = await createTestApp();
    user = await signUp(ctx, 'dana@test.io');
    seeded = await seedGitHub(ctx, user.workspaceId, user.userId, {
      githubUserId: 4242,
    });
  });
  afterAll(() => ctx.close());

  it('allows one active sync per account and cancels a queued one', async () => {
    const path = `/api/v1/workspaces/${user.workspaceId}/github/accounts/${seeded.account.id}/sync`;
    const first = await ctx
      .http()
      .post(path)
      .set('Cookie', user.cookie)
      .send({ syncType: 'INITIAL' })
      .expect(202);
    expect(first.body.data.status).toBe('QUEUED');
    const second = await ctx
      .http()
      .post(path)
      .set('Cookie', user.cookie)
      .send({ syncType: 'INITIAL' })
      .expect(409);
    expect(second.body.error).toMatchObject({
      code: 'SYNC_ALREADY_RUNNING',
      details: { syncJobId: first.body.data.syncJobId },
    });

    const cancelled = await ctx
      .http()
      .post(
        `/api/v1/workspaces/${user.workspaceId}/sync-jobs/${first.body.data.syncJobId}/cancel`,
      )
      .set('Cookie', user.cookie)
      .expect(200);
    expect(cancelled.body.data.status).toBe('CANCELLED');
    await ctx
      .http()
      .post(path)
      .set('Cookie', user.cookie)
      .send({ syncType: 'INITIAL' })
      .expect(202);
  });

  it('rejects repositories the account cannot reach', async () => {
    const other = await signUp(ctx, 'eve@test.io');
    const theirs = await seedGitHub(ctx, other.workspaceId, other.userId);
    const res = await ctx
      .http()
      .post(
        `/api/v1/workspaces/${other.workspaceId}/github/accounts/${theirs.account.id}/sync`,
      )
      .set('Cookie', other.cookie)
      .send({ syncType: 'MANUAL', repositoryIds: [seeded.repo.id] })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  describe('engine', () => {
    let runner: SyncRunner;
    let prisma: PrismaService;
    let fake: ReturnType<typeof fakeOctokit>;

    beforeAll(async () => {
      prisma = ctx.get(PrismaService);
      fake = fakeOctokit(4242, { failOnPage: 2 });
      const moduleRef = await Test.createTestingModule({
        providers: [
          SyncRunner,
          PullRequestSyncService,
          ActivityRecorder,
          { provide: PrismaService, useValue: prisma },
          {
            provide: GitHubClientFactory,
            useValue: { forAccount: async () => fake.octokit },
          },
          {
            provide: RepositoryDiscoveryService,
            useValue: { discover: async () => ({}) },
          },
          {
            provide: AnalysisScheduler,
            useValue: { maybeAutoEnqueue: async () => null },
          },
          {
            provide: SummaryStaleMarker,
            useValue: { markForDate: async () => undefined },
          },
          {
            provide: getQueueToken(QueueName.GITHUB_SYNC),
            useValue: { addBulk: async () => [] },
          },
          {
            provide: getQueueToken(QueueName.ACHIEVEMENT),
            useValue: { add: async () => ({}) },
          },
        ],
      }).compile();
      runner = moduleRef.get(SyncRunner);
    });

    it('resumes from the last persisted page after a crash and never duplicates records', async () => {
      await prisma.syncJob.updateMany({
        where: {
          githubAccountId: seeded.account.id,
          status: { in: ['QUEUED', 'RUNNING'] },
        },
        data: { status: 'CANCELLED' },
      });
      const job = await prisma.syncJob.create({
        data: {
          workspaceId: user.workspaceId,
          githubAccountId: seeded.account.id,
          syncType: 'INITIAL',
          status: 'RUNNING',
          startedAt: new Date(),
          progress: { reposTotal: 1 },
        },
      });
      const data = {
        v: 1 as const,
        workspaceId: user.workspaceId,
        syncJobId: job.id,
        repositoryId: seeded.repo.id,
      };

      // Page 2 fails with a transient error: the job throws (BullMQ would retry).
      await expect(runner.runRepository(data)).rejects.toThrow();
      const cp = await prisma.syncCheckpoint.findFirstOrThrow({
        where: { syncJobId: job.id },
      });
      expect(cp.page).toBe(2);
      const afterCrash = await prisma.pullRequest.count({
        where: { repositoryId: seeded.repo.id },
      });

      // The retry starts at page 2, not page 1.
      const getsBefore = fake.calls.get;
      await runner.runRepository(data);
      expect(fake.calls.get - getsBefore).toBe(70);

      const prs = await prisma.pullRequest.count({
        where: { repositoryId: seeded.repo.id },
      });
      expect(afterCrash).toBe(50); // the seeded PR #1 is the same PR, upserted in place
      expect(prs).toBe(120);
      const done = await prisma.syncJob.findUniqueOrThrow({
        where: { id: job.id },
      });
      expect(done.status).toBe('COMPLETED');
      expect(done.progress).toMatchObject({ reposDone: 1, prsProcessed: 120 });

      // Running again (an at-least-once redelivery) changes nothing.
      await runner.runRepository(data);
      expect(
        await prisma.pullRequest.count({
          where: { repositoryId: seeded.repo.id },
        }),
      ).toBe(120);
      expect(
        await prisma.pullRequestCommit.count({
          where: { pullRequest: { repositoryId: seeded.repo.id } },
        }),
      ).toBe(120);
    });

    it('attributes activity only to the connected identity that acted', async () => {
      const events = await prisma.activityEvent.groupBy({
        by: ['eventType'],
        where: { workspaceId: user.workspaceId },
        _count: true,
      });
      const counts = Object.fromEntries(
        events.map((e) => [e.eventType, e._count]),
      );
      expect(counts.PR_OPENED).toBe(120);
      expect(counts.PR_MERGED).toBe(120);
      expect(counts.COMMIT_AUTHORED).toBe(120);
      // Reviews were by GitHub user 42, who isn't a connected identity.
      expect(counts.REVIEW_SUBMITTED).toBeUndefined();
    });

    it('serves a timezone-aware heatmap with honest data status', async () => {
      const res = await ctx
        .http()
        .get(
          `/api/v1/workspaces/${user.workspaceId}/activity/heatmap?year=2026&timezone=Asia/Kolkata`,
        )
        .set('Cookie', user.cookie)
        .expect(200);
      const days = res.body.data.days as {
        date: string;
        prsMerged: number;
        dataStatus: string;
        activityScore: number;
      }[];
      expect(days).toHaveLength(365);
      expect(days.reduce((s, d) => s + d.prsMerged, 0)).toBe(120);
      expect(Math.max(...days.map((d) => d.activityScore))).toBe(4);
      expect(res.body.data.coverage.status).toBe('COMPLETE');

      const daily = await ctx
        .http()
        .get(
          `/api/v1/workspaces/${user.workspaceId}/activity/daily/2026-01-02?timezone=UTC`,
        )
        .set('Cookie', user.cookie)
        .expect(200);
      expect(daily.body.data.prsMerged).toBeGreaterThan(0);
      expect(daily.body.data.events[0].repository.fullName).toBe(
        seeded.repo.fullName,
      );
    });
  });
});
