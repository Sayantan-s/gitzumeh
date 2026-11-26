import { classifyGitHubError } from './github-errors.js';

const err = (
  status: number,
  headers: Record<string, string> = {},
  message = 'x',
) => ({ status, message, response: { headers } });

describe('classifyGitHubError', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');

  it('maps 401 to AUTH (reauthorization)', () => {
    expect(classifyGitHubError(err(401)).kind).toBe('AUTH');
  });

  it('maps exhausted primary limit to RATE_LIMITED with the reset time', () => {
    const reset = String(now / 1000 + 600);
    const e = classifyGitHubError(
      err(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset }),
      now,
    );
    expect(e.kind).toBe('RATE_LIMITED');
    expect(e.retryAt?.getTime()).toBe(now + 600_000);
    expect(e.retryable).toBe(true);
  });

  it('maps secondary limits using retry-after', () => {
    const e = classifyGitHubError(
      err(
        403,
        { 'retry-after': '30' },
        'You have exceeded a secondary rate limit',
      ),
      now,
    );
    expect(e.kind).toBe('RATE_LIMITED');
    expect(e.retryAt?.getTime()).toBe(now + 30_000);
  });

  it('maps a plain 403 to PERMISSION (not retried)', () => {
    const e = classifyGitHubError(
      err(403, { 'x-ratelimit-remaining': '4000' }),
    );
    expect(e.kind).toBe('PERMISSION');
    expect(e.retryable).toBe(false);
  });

  it.each([
    [404, 'NOT_FOUND'],
    [502, 'TRANSIENT'],
    [422, 'INVALID'],
  ])('maps %s to %s', (status, kind) => {
    expect(classifyGitHubError(err(status)).kind).toBe(kind);
  });

  it('treats network errors as transient', () => {
    expect(
      classifyGitHubError({ code: 'ECONNRESET', message: 'socket hang up' })
        .kind,
    ).toBe('TRANSIENT');
  });

  it('never leaks the raw message into the code', () => {
    expect(
      classifyGitHubError(err(401, {}, 'Bad credentials ghu_abc')).code,
    ).toBe('GITHUB_AUTH_401');
  });
});
