import {
  createTestApp,
  seedGitHub,
  signUp,
  type TestContext,
} from './harness.js';

describe('Consent-gated analysis (e2e)', () => {
  let ctx: TestContext;
  let alice: Awaited<ReturnType<typeof signUp>>;
  let seeded: Awaited<ReturnType<typeof seedGitHub>>;
  const base = () => `/api/v1/workspaces/${alice.workspaceId}`;

  beforeAll(async () => {
    ctx = await createTestApp();
    alice = await signUp(ctx, 'carol@test.io');
    seeded = await seedGitHub(ctx, alice.workspaceId, alice.userId, {
      aiEnabled: false,
    });
  });
  afterAll(() => ctx.close());

  it('refuses analysis while the repository has AI disabled', async () => {
    const res = await ctx
      .http()
      .post(`${base()}/pull-requests/${seeded.pr.id}/analyze`)
      .set('Cookie', alice.cookie)
      .send({})
      .expect(409);
    expect(res.body.error.code).toBe('REPOSITORY_AI_DISABLED');
  });

  it('refuses analysis without consent', async () => {
    await ctx
      .http()
      .patch(`${base()}/repositories/${seeded.repo.id}`)
      .set('Cookie', alice.cookie)
      .send({ aiAnalysisEnabled: true })
      .expect(200);
    const res = await ctx
      .http()
      .post(`${base()}/pull-requests/${seeded.pr.id}/analyze`)
      .set('Cookie', alice.cookie)
      .send({})
      .expect(403);
    expect(res.body.error).toMatchObject({
      code: 'CONSENT_REQUIRED',
      details: { scope: 'PR_DIFF_ANALYSIS' },
    });
  });

  it('requires consent under the current policy version', async () => {
    const res = await ctx
      .http()
      .post(`${base()}/consents`)
      .set('Cookie', alice.cookie)
      .send({ scope: 'PR_DIFF_ANALYSIS', policyVersion: '1999-01' })
      .expect(409);
    expect(res.body.error.details.currentPolicyVersion).toBeTruthy();
  });

  it('queues a versioned analysis after consent, and cancels it on revocation', async () => {
    const policy = await ctx
      .http()
      .get(`${base()}/consents/policy`)
      .set('Cookie', alice.cookie)
      .expect(200);
    const consent = await ctx
      .http()
      .post(`${base()}/consents`)
      .set('Cookie', alice.cookie)
      .send({
        scope: 'PR_DIFF_ANALYSIS',
        policyVersion: policy.body.data.version,
      })
      .expect(201);

    const queued = await ctx
      .http()
      .post(`${base()}/pull-requests/${seeded.pr.id}/analyze`)
      .set('Cookie', alice.cookie)
      .send({})
      .expect(202);
    expect(queued.body.data).toMatchObject({ status: 'PENDING', version: 1 });
    const busy = await ctx
      .http()
      .post(`${base()}/pull-requests/${seeded.pr.id}/reanalyze`)
      .set('Cookie', alice.cookie)
      .send({})
      .expect(409);
    expect(busy.body.error.code).toBe('ANALYSIS_IN_PROGRESS');

    const revoked = await ctx
      .http()
      .post(`${base()}/consents/${consent.body.data.id}/revoke`)
      .set('Cookie', alice.cookie)
      .expect(200);
    expect(revoked.body.data).toMatchObject({
      status: 'REVOKED',
      cancelledAnalyses: 1,
    });
    const status = await ctx
      .http()
      .get(`${base()}/analyses/${queued.body.data.analysisId}/status`)
      .set('Cookie', alice.cookie);
    // The cancelled analysis is skipped, or deleted under the default derived-data policy.
    expect([200, 404]).toContain(status.status);
    if (status.status === 200)
      expect(status.body.data.outcome).toBe('SKIPPED_NO_CONSENT');
  });

  it('forces metadata-only analysis when the workspace requires it', async () => {
    await ctx
      .http()
      .patch(`${base()}/privacy/settings`)
      .set('Cookie', alice.cookie)
      .send({ metadataOnlyMode: true })
      .expect(200);
    const policy = await ctx
      .http()
      .get(`${base()}/consents/policy`)
      .set('Cookie', alice.cookie);
    // Diff consent alone doesn't cover metadata-only mode's scope.
    const res = await ctx
      .http()
      .post(`${base()}/pull-requests/${seeded.pr.id}/analyze`)
      .set('Cookie', alice.cookie)
      .send({ analysisMode: 'DIFF_AND_METADATA' })
      .expect(403);
    expect(res.body.error.details.scope).toBe('PR_METADATA_ANALYSIS');
    await ctx
      .http()
      .post(`${base()}/consents`)
      .set('Cookie', alice.cookie)
      .send({
        scope: 'PR_METADATA_ANALYSIS',
        policyVersion: policy.body.data.version,
      })
      .expect(201);
    const ok = await ctx
      .http()
      .post(`${base()}/pull-requests/${seeded.pr.id}/analyze`)
      .set('Cookie', alice.cookie)
      .send({ analysisMode: 'DIFF_AND_METADATA' })
      .expect(202);
    const a = await ctx
      .http()
      .get(`${base()}/analyses/${ok.body.data.analysisId}`)
      .set('Cookie', alice.cookie)
      .expect(200);
    expect(a.body.data.mode).toBe('METADATA_ONLY');
  });
});
