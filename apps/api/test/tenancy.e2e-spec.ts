import {
  createTestApp,
  seedGitHub,
  signUp,
  type TestContext,
} from './harness.js';

describe('Auth and tenant isolation (e2e)', () => {
  let ctx: TestContext;
  let alice: Awaited<ReturnType<typeof signUp>>;
  let bob: Awaited<ReturnType<typeof signUp>>;
  let seeded: Awaited<ReturnType<typeof seedGitHub>>;

  beforeAll(async () => {
    ctx = await createTestApp();
    alice = await signUp(ctx, 'alice@test.io');
    bob = await signUp(ctx, 'bob@test.io');
    seeded = await seedGitHub(ctx, alice.workspaceId, alice.userId);
  });
  afterAll(() => ctx.close());

  it('answers 401 in the error envelope without a session, with a request id', async () => {
    const res = await ctx.http().get('/api/v1/me').expect(401);
    expect(res.body.error.code).toBe('AUTH_REQUIRED');
    expect(res.headers['x-request-id']).toMatch(/^req_/);
  });

  it.each(['createdAtGithub', 'updatedAtGithub', 'mergedAtGithub'])(
    'lists pull requests sorted by %s',
    async (sortBy) => {
      // `nulls` ordering is valid only on nullable columns; a required one used to 500.
      const res = await ctx
        .http()
        .get(`/api/v1/workspaces/${alice.workspaceId}/pull-requests`)
        .query({ sortBy, sortOrder: 'desc' })
        .set('Cookie', alice.cookie)
        .expect(200);
      expect(res.body.data.map((p: { id: string }) => p.id)).toContain(
        seeded.pr.id,
      );
    },
  );

  it('lists own repositories before forks and archived ones, latest push first', async () => {
    const { prisma } = seeded;
    const make = (name: string, extra: object) =>
      prisma.repository.create({
        data: {
          workspaceId: alice.workspaceId,
          githubRepositoryId: BigInt(Math.floor(Math.random() * 1e9)),
          ownerLogin: 'alice',
          name,
          fullName: `alice/${name}`,
          htmlUrl: `https://github.com/alice/${name}`,
          ...extra,
        },
      });
    const day = (n: number) => new Date(Date.UTC(2026, 0, n));
    await make('fork-new', { isFork: true, pushedAtGithub: day(30) });
    await make('own-old', { pushedAtGithub: day(2) });
    await make('archived', { isArchived: true, pushedAtGithub: day(29) });
    await make('own-new', { pushedAtGithub: day(20) });
    await make('own-never', {});

    const res = await ctx
      .http()
      .get(`/api/v1/workspaces/${alice.workspaceId}/repositories`)
      .query({ search: 'alice/' })
      .set('Cookie', alice.cookie)
      .expect(200);
    expect(res.body.data.map((r: { name: string }) => r.name)).toEqual([
      'own-new',
      'own-old',
      'own-never',
      'archived',
      'fork-new',
    ]);
  });

  it('rejects a forged session cookie', async () => {
    await ctx
      .http()
      .get('/api/v1/me')
      .set('Cookie', 'better-auth.session_token=forged.value')
      .expect(401);
  });

  it('onboards a personal workspace owned by the new user', async () => {
    const res = await ctx
      .http()
      .get('/api/v1/workspaces')
      .set('Cookie', alice.cookie)
      .expect(200);
    expect(res.body.data).toEqual([
      expect.objectContaining({ type: 'PERSONAL', role: 'OWNER' }),
    ]);
    expect(res.body.meta.requestId).toBeTruthy();
  });

  // Every workspace-scoped resource answers 404 to another tenant, even with a correct id.
  it.each([
    ['workspace', () => `/api/v1/workspaces/${alice.workspaceId}`],
    ['members', () => `/api/v1/workspaces/${alice.workspaceId}/members`],
    [
      'github accounts',
      () => `/api/v1/workspaces/${alice.workspaceId}/github/accounts`,
    ],
    [
      'repository',
      () =>
        `/api/v1/workspaces/${alice.workspaceId}/repositories/${seeded.repo.id}`,
    ],
    [
      'pull request',
      () =>
        `/api/v1/workspaces/${alice.workspaceId}/pull-requests/${seeded.pr.id}`,
    ],
    [
      'heatmap',
      () => `/api/v1/workspaces/${alice.workspaceId}/activity/heatmap`,
    ],
    ['consents', () => `/api/v1/workspaces/${alice.workspaceId}/consents`],
    ['audit logs', () => `/api/v1/workspaces/${alice.workspaceId}/audit-logs`],
  ])('hides %s from another user', async (_, path) => {
    const res = await ctx
      .http()
      .get(path())
      .set('Cookie', bob.cookie)
      .expect(404);
    expect(res.body.error.code).toBe('WORKSPACE_NOT_FOUND');
  });

  it("can't reach another workspace's records through your own workspace id", async () => {
    await ctx
      .http()
      .get(
        `/api/v1/workspaces/${bob.workspaceId}/pull-requests/${seeded.pr.id}`,
      )
      .set('Cookie', bob.cookie)
      .expect(404);
    await ctx
      .http()
      .get(
        `/api/v1/workspaces/${bob.workspaceId}/repositories/${seeded.repo.id}`,
      )
      .set('Cookie', bob.cookie)
      .expect(404);
    await ctx
      .http()
      .post(`/api/v1/workspaces/${bob.workspaceId}/companies`)
      .set('Cookie', bob.cookie)
      .send({ name: 'Bob Co' })
      .expect(201)
      .then(async (c) => {
        // Mapping someone else's repository into your company is refused.
        await ctx
          .http()
          .post(
            `/api/v1/workspaces/${bob.workspaceId}/companies/${c.body.data.id}/repositories`,
          )
          .set('Cookie', bob.cookie)
          .send({ repositoryId: seeded.repo.id })
          .expect(404);
      });
  });

  it('enforces roles and the last-owner rule in team workspaces', async () => {
    const team = await ctx
      .http()
      .post('/api/v1/workspaces')
      .set('Cookie', alice.cookie)
      .send({ name: 'Team' })
      .expect(201);
    const wsId = team.body.data.id;
    const invite = await ctx
      .http()
      .post(`/api/v1/workspaces/${wsId}/members/invitations`)
      .set('Cookie', alice.cookie)
      .send({ email: 'bob@test.io' })
      .expect(201);
    await ctx
      .http()
      .post('/api/v1/invitations/accept')
      .set('Cookie', bob.cookie)
      .send({ token: invite.body.data.token })
      .expect(200);
    // A used invitation can't be replayed.
    await ctx
      .http()
      .post('/api/v1/invitations/accept')
      .set('Cookie', bob.cookie)
      .send({ token: invite.body.data.token })
      .expect(404);

    const forbidden = await ctx
      .http()
      .patch(`/api/v1/workspaces/${wsId}`)
      .set('Cookie', bob.cookie)
      .send({ name: 'x' })
      .expect(403);
    expect(forbidden.body.error.code).toBe('ACCESS_DENIED');
    await ctx
      .http()
      .delete(`/api/v1/workspaces/${wsId}`)
      .set('Cookie', bob.cookie)
      .expect(403);

    const leave = await ctx
      .http()
      .post(`/api/v1/workspaces/${wsId}/leave`)
      .set('Cookie', alice.cookie)
      .expect(409);
    expect(leave.body.error.code).toBe('INVALID_STATE_TRANSITION');
    await ctx
      .http()
      .post(`/api/v1/workspaces/${wsId}/leave`)
      .set('Cookie', bob.cookie)
      .expect(204);
    await ctx
      .http()
      .get(`/api/v1/workspaces/${wsId}`)
      .set('Cookie', bob.cookie)
      .expect(404);
  });

  it('validates bodies and rejects unknown fields (no mass assignment)', async () => {
    const bad = await ctx
      .http()
      .patch('/api/v1/me')
      .set('Cookie', alice.cookie)
      .send({ timezone: 'Mars/Base' })
      .expect(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
    await ctx
      .http()
      .patch('/api/v1/me')
      .set('Cookie', alice.cookie)
      .send({ timezone: 'Asia/Kolkata', role: 'admin' })
      .expect(400);
    const ok = await ctx
      .http()
      .patch('/api/v1/me')
      .set('Cookie', alice.cookie)
      .send({ timezone: 'Asia/Kolkata' })
      .expect(200);
    expect(ok.body.data.timezone).toBe('Asia/Kolkata');
    // Only allowed repository fields can change.
    await ctx
      .http()
      .patch(
        `/api/v1/workspaces/${alice.workspaceId}/repositories/${seeded.repo.id}`,
      )
      .set('Cookie', alice.cookie)
      .send({ fullName: 'evil/repo' })
      .expect(400);
  });

  it('never exposes encrypted credentials', async () => {
    const res = await ctx
      .http()
      .get(`/api/v1/workspaces/${alice.workspaceId}/github/accounts`)
      .set('Cookie', alice.cookie)
      .expect(200);
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/encrypted|keyVersion|token/i);
    expect(res.body.data.accounts[0].githubUserId).toEqual(
      String(seeded.account.githubUserId),
    );
  });
});
