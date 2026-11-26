import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';
import { dateSchema, idSchema, queryBool } from '../common/schemas.js';
import { CATEGORIES } from '../code-analysis/analysis.schema.js';

export const listPullRequestsSchema = paginationSchema.extend({
  companyId: idSchema.optional(),
  repositoryId: idSchema.optional(),
  githubAccountId: idSchema.optional(),
  state: z.enum(['OPEN', 'CLOSED']).optional(),
  isMerged: queryBool.optional(),
  author: z.string().max(100).optional(),
  category: z.enum(CATEGORIES).optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  search: z.string().trim().min(1).max(200).optional(),
  sortBy: z
    .enum(['createdAtGithub', 'updatedAtGithub', 'mergedAtGithub'])
    .default('createdAtGithub'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});
export type ListPullRequests = z.infer<typeof listPullRequestsSchema>;

export const analyzeSchema = z.strictObject({
  analysisMode: z
    .enum(['DIFF_AND_METADATA', 'METADATA_ONLY'])
    .default('DIFF_AND_METADATA'),
  force: z.boolean().default(false),
});
export type Analyze = z.infer<typeof analyzeSchema>;

export const listAnalysesSchema = paginationSchema.extend({
  status: z
    .enum(['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'SKIPPED'])
    .optional(),
  category: z.enum(CATEGORIES).optional(),
  pullRequestId: idSchema.optional(),
});
export type ListAnalyses = z.infer<typeof listAnalysesSchema>;
