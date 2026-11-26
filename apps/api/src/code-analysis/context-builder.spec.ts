import { buildContext } from './context-builder.js';

const meta = {
  title: 'Optimize API requests',
  body: 'Uses token ghp_aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789',
  baseBranch: 'main',
  headBranch: 'cache',
  commitMessages: ['Add query client'],
  coAuthored: false,
  authorIsSoleCommitter: true,
};

describe('buildContext', () => {
  it('redacts, prioritizes source, and never includes excluded files', () => {
    const ctx = buildContext(
      meta,
      [
        {
          filename: 'README.md',
          status: 'modified',
          additions: 1,
          deletions: 0,
          patch: '@@ -1 +1 @@\n+docs',
        },
        {
          filename: 'src/api/client.ts',
          status: 'added',
          additions: 2,
          deletions: 0,
          patch:
            '@@ -0,0 +1,2 @@\n+const password = "hunter2hunter2"\n+export {}',
        },
        {
          filename: '.env',
          status: 'modified',
          additions: 1,
          deletions: 0,
          patch: '@@ -1 +1 @@\n+SECRET=abc',
        },
        {
          filename: 'package-lock.json',
          status: 'modified',
          additions: 900,
          deletions: 10,
          patch: '@@ ...',
        },
      ],
      'DIFF_AND_METADATA',
    );
    const all = ctx.chunks.flat().map((s) => s.label);
    expect(all[0]).toBe('DIFF src/api/client.ts');
    expect(all).not.toContain('DIFF .env');
    expect(all).not.toContain('DIFF package-lock.json');
    expect(ctx.fileListSection.content).not.toContain('.env');
    expect(ctx.metadataSection.content).not.toContain('ghp_');
    expect(ctx.submittedText).not.toContain('hunter2hunter2');
    expect(ctx.stats.redactions).toBeGreaterThanOrEqual(2);
    expect(ctx.ranges.get('src/api/client.ts')).toEqual([[1, 2]]);
  });

  it('sends no code in metadata-only mode', () => {
    const ctx = buildContext(
      meta,
      [
        {
          filename: 'src/a.ts',
          status: 'added',
          additions: 1,
          deletions: 0,
          patch: '@@ -0,0 +1 @@\n+x',
        },
      ],
      'METADATA_ONLY',
    );
    expect(ctx.chunks).toHaveLength(0);
    expect(ctx.limitations.join(' ')).toMatch(/Metadata-only/);
  });
});
