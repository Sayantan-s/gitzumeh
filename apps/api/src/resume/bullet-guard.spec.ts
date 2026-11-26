import { bulletIsGrounded } from './bullet-guard.js';

describe('bulletIsGrounded', () => {
  const source =
    'Introduced React Query caching with a 5 minute stale time across the dashboard.';

  it('accepts bullets whose numbers appear in the source', () => {
    expect(
      bulletIsGrounded(
        'Introduced React Query caching with a 5 minute stale time',
        source,
      ),
    ).toBe(true);
  });

  it('rejects invented metrics', () => {
    expect(
      bulletIsGrounded(
        'Reduced API latency by 40% with React Query caching',
        source,
      ),
    ).toBe(false);
  });

  it('rejects invented ownership claims', () => {
    expect(
      bulletIsGrounded('Spearheaded the caching architecture', source),
    ).toBe(false);
  });
});
