import { z } from 'zod';

export const SCHEMA_VERSION = 'pr-analysis/v1';

export const CATEGORIES = [
  'feature',
  'performance',
  'architecture',
  'bug_fix',
  'integration',
  'infrastructure',
  'testing',
  'security',
  'other',
] as const;

const evidenceSchema = z.object({
  filePath: z.string().max(1000),
  changeType: z.enum(['added', 'modified', 'removed']),
  startLine: z.number().int().positive().nullable().optional(),
  endLine: z.number().int().positive().nullable().optional(),
});

/** ai-code-analysis.md §8 contract, plus the model's own stated limitations. */
export const PRAnalysisSchema = z.object({
  problem: z.string().max(2000),
  summary: z.string().max(4000),
  implementation: z
    .array(
      z.object({
        description: z.string().max(2000),
        evidence: z.array(evidenceSchema).max(20),
      }),
    )
    .max(30),
  technologies: z.array(z.string().max(80)).max(30),
  category: z.enum(CATEGORIES),
  impact: z.object({
    description: z.string().max(2000),
    verified: z.boolean(),
    metric: z.string().max(300).nullable(),
  }),
  resumeBullet: z.string().max(400),
  confidence: z.number().min(0).max(1),
  limitations: z.array(z.string().max(500)).max(10).optional(),
});
export type PRAnalysis = z.infer<typeof PRAnalysisSchema>;

/** Per-chunk findings for large PRs, synthesized into one PRAnalysis afterwards. */
export const ChunkFindingsSchema = z.object({
  findings: z
    .array(
      z.object({
        description: z.string().max(2000),
        evidence: z.array(evidenceSchema).max(20),
      }),
    )
    .max(30),
  technologies: z.array(z.string().max(80)).max(30),
  notes: z.array(z.string().max(500)).max(10),
});
export type ChunkFindings = z.infer<typeof ChunkFindingsSchema>;
