import { createHmac, randomUUID } from 'node:crypto';
import { createTestApp, type TestContext } from './harness.js';

const sign = (body: string) =>
  `sha256=${createHmac('sha256', process.env.GITHUB_WEBHOOK_SECRET!).update(body).digest('hex')}`;

describe('GitHub webhooks (e2e)', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(() => ctx.close());

  const post = (body: string, headers: Record<string, string>) => {
    let r = ctx
      .http()
      .post('/webhooks/github')
      .set('Content-Type', 'application/json');
    for (const [k, v] of Object.entries(headers)) r = r.set(k, v);
    return r.send(body);
  };
  const payload = JSON.stringify({
    action: 'opened',
    number: 7,
    pull_request: { number: 7 },
    repository: { id: 123 },
    installation: { id: 9 },
  });

  it('rejects an invalid signature', async () => {
    await post(payload, {
      'X-Hub-Signature-256': 'sha256=deadbeef',
      'X-GitHub-Delivery': randomUUID(),
      'X-GitHub-Event': 'pull_request',
    }).expect(401);
  });

  it('rejects a body changed after signing', async () => {
    await post(payload.replace('opened', 'closed'), {
      'X-Hub-Signature-256': sign(payload),
      'X-GitHub-Delivery': randomUUID(),
      'X-GitHub-Event': 'pull_request',
    }).expect(401);
  });

  it('accepts a signed delivery once and deduplicates redeliveries', async () => {
    const id = randomUUID();
    const headers = {
      'X-Hub-Signature-256': sign(payload),
      'X-GitHub-Delivery': id,
      'X-GitHub-Event': 'pull_request',
    };
    const first = await post(payload, headers).expect(202);
    expect(first.body).toEqual({ received: true, result: 'queued' });
    const again = await post(payload, headers).expect(202);
    expect(again.body.result).toBe('duplicate');

    const { PrismaService } = await import('../src/database/prisma.service.js');
    const events = await ctx
      .get<InstanceType<typeof PrismaService>>(PrismaService)
      .webhookEvent.findMany({ where: { deliveryId: id } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      eventName: 'pull_request',
      action: 'opened',
      pullRequestNumber: 7,
      status: 'QUEUED',
    });
  });

  it('ignores events it does not handle', async () => {
    const body = JSON.stringify({ zen: 'Keep it logically awesome.' });
    const res = await post(body, {
      'X-Hub-Signature-256': sign(body),
      'X-GitHub-Delivery': randomUUID(),
      'X-GitHub-Event': 'ping',
    }).expect(202);
    expect(res.body.result).toBe('ignored');
  });
});
