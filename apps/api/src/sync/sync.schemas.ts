import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';
import { idSchema } from '../common/schemas.js';

export const startSyncSchema = z.strictObject({
  syncType: z.enum(['INITIAL', 'INCREMENTAL', 'MANUAL']).default('INCREMENTAL'),
  repositoryIds: z.array(idSchema).max(500).optional(),
});
export type StartSync = z.infer<typeof startSyncSchema>;

export const listSyncJobsSchema = paginationSchema.extend({
  status: z
    .enum(['QUEUED', 'RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED'])
    .optional(),
  githubAccountId: idSchema.optional(),
});
export type ListSyncJobs = z.infer<typeof listSyncJobsSchema>;
