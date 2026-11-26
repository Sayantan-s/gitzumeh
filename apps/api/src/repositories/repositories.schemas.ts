import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';
import { idSchema, queryBool } from '../common/schemas.js';

export const listRepositoriesSchema = paginationSchema.extend({
  isSelected: queryBool.optional(),
  githubAccountId: idSchema.optional(),
  companyId: idSchema.optional(),
  search: z.string().trim().min(1).max(100).optional(),
});
export type ListRepositories = z.infer<typeof listRepositoriesSchema>;

/** Only these fields may change; selection and AI eligibility are separate controls. */
export const updateRepositorySchema = z
  .strictObject({ isSelected: z.boolean(), aiAnalysisEnabled: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateRepository = z.infer<typeof updateRepositorySchema>;
