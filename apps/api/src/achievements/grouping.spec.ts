import { groupPullRequests, issueRefs, type GroupablePr } from './grouping.js';

const pr = (id: string, over: Partial<GroupablePr> = {}): GroupablePr => ({
  id,
  repositoryId: 'r1',
  title: 'Change',
  body: null,
  mergedAt: new Date('2026-01-10'),
  files: [],
  technologies: [],
  category: 'other',
  confidence: 0.5,
  ...over,
});

describe('groupPullRequests', () => {
  it('groups PRs that touch the same module with the same technology', () => {
    const groups = groupPullRequests([
      pr('a', {
        title: 'Add React Query client',
        files: ['src/api/client.ts', 'src/api/hooks.ts'],
        technologies: ['React Query'],
        category: 'performance',
      }),
      pr('b', {
        title: 'React Query cache invalidation',
        files: ['src/api/hooks.ts', 'src/api/cache.ts'],
        technologies: ['React Query'],
        category: 'performance',
        mergedAt: new Date('2026-01-14'),
      }),
      pr('c', {
        title: 'Update footer copy',
        files: ['src/ui/footer.tsx'],
        category: 'other',
      }),
    ]);
    expect(groups).toEqual([expect.objectContaining({ prIds: ['a', 'b'] })]);
  });

  it('links PRs across repositories only through a shared issue reference', () => {
    const groups = groupPullRequests([
      pr('a', {
        repositoryId: 'r1',
        title: 'Billing API (PAY-42)',
        files: ['api/billing.ts'],
      }),
      pr('b', {
        repositoryId: 'r2',
        title: 'Billing UI for PAY-42',
        files: ['web/billing.tsx'],
      }),
      pr('c', {
        repositoryId: 'r3',
        title: 'Billing UI',
        files: ['web/billing.tsx'],
      }),
    ]);
    expect(groups.map((g) => g.prIds)).toEqual([['a', 'b']]);
  });

  it('keeps substantial, well-understood single PRs and drops trivial ones', () => {
    const groups = groupPullRequests([
      pr('big', { category: 'feature', confidence: 0.8, files: ['x.ts'] }),
      pr('tiny', { category: 'other', confidence: 0.9, files: ['y.ts'] }),
    ]);
    expect(groups.map((g) => g.prIds)).toEqual([['big']]);
  });

  it('is deterministic', () => {
    const input = [
      pr('a', { files: ['s/a.ts'], title: 'cache layer' }),
      pr('b', { files: ['s/a.ts'], title: 'cache layer tests' }),
    ];
    expect(groupPullRequests(input)).toEqual(
      groupPullRequests([...input].reverse()),
    );
  });
});

describe('issueRefs', () => {
  it('finds GitHub and tracker references', () => {
    expect(
      [...issueRefs('Fixes #12 and relates to ABC-7 (see #300)')].sort(),
    ).toEqual(['#12', '#300', 'ABC-7']);
  });
});
