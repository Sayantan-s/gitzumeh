import type { PRAnalysis } from './analysis.schema.js';
import { validateAnalysis } from './evidence-validator.js';

const base: PRAnalysis = {
  problem: 'Repeated API requests',
  summary: 'Added React Query caching',
  implementation: [
    {
      description: 'Cache-first query client with 5 minute staleTime',
      evidence: [
        {
          filePath: 'src/api/client.ts',
          changeType: 'added',
          startLine: 11,
          endLine: 12,
        },
      ],
    },
    {
      description: 'Invented change',
      evidence: [{ filePath: 'src/not-in-pr.ts', changeType: 'modified' }],
    },
  ],
  technologies: ['React Query', 'React Query', 'TypeScript'],
  category: 'performance',
  impact: {
    description: 'Expected to reduce repeated requests',
    verified: true,
    metric: 'Reduced latency by 40%',
  },
  resumeBullet: 'Introduced client-side caching with React Query.',
  confidence: 0.9,
};
const files = [{ id: 'f1', filename: 'src/api/client.ts', status: 'modified' }];
const ranges = new Map<string, [number, number][]>([
  ['src/api/client.ts', [[10, 13]]],
]);

describe('validateAnalysis', () => {
  const v = validateAnalysis(
    base,
    files,
    ranges,
    'diff text with staleTime: 5 * 60 * 1000',
  );

  it('keeps only evidence for files in the PR and drops unsupported claims', () => {
    expect(v.analysis.implementation).toHaveLength(1);
    expect(v.removedClaims).toBe(1);
    expect(v.evidence).toEqual([
      expect.objectContaining({
        pullRequestFileId: 'f1',
        startLine: 11,
        endLine: 12,
      }),
    ]);
  });

  it('takes the change type from GitHub, not the model', () => {
    expect(v.analysis.implementation[0].evidence[0].changeType).toBe(
      'modified',
    );
  });

  it('removes metrics not present in the evidence and marks impact unverified', () => {
    expect(v.analysis.impact.metric).toBeNull();
    expect(v.analysis.impact.verified).toBe(false);
  });

  it('lowers confidence when claims were removed and dedupes technologies', () => {
    expect(v.analysis.confidence).toBeLessThanOrEqual(0.6);
    expect(v.analysis.technologies).toEqual(['React Query', 'TypeScript']);
  });

  it('drops line ranges outside the shown hunks', () => {
    const r = validateAnalysis(
      {
        ...base,
        implementation: [
          {
            description: 'x',
            evidence: [
              {
                filePath: 'src/api/client.ts',
                changeType: 'modified',
                startLine: 500,
                endLine: 510,
              },
            ],
          },
        ],
      },
      files,
      ranges,
      '',
    );
    expect(r.evidence[0].startLine).toBeNull();
  });
});
