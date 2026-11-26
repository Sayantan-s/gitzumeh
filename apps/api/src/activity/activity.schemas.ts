import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';
import { dateSchema, idSchema, timezoneSchema } from '../common/schemas.js';

const filters = {
  timezone: timezoneSchema.optional(),
  companyId: idSchema.optional(),
  repositoryId: idSchema.optional(),
  githubAccountId: idSchema.optional(),
};

export const heatmapQuerySchema = z.object({
  year: z.coerce.number().int().min(2008).max(2100).optional(),
  ...filters,
});
export type HeatmapQuery = z.infer<typeof heatmapQuerySchema>;

export const dailyQuerySchema = z.object(filters);
export type DailyQuery = z.infer<typeof dailyQuerySchema>;

const range = z
  .object({
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    ...filters,
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: 'from must not be after to',
    path: ['to'],
  });

export const timelineQuerySchema = paginationSchema.extend({
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  eventType: z
    .enum([
      'PR_OPENED',
      'PR_MERGED',
      'PR_CLOSED',
      'COMMIT_AUTHORED',
      'REVIEW_SUBMITTED',
    ])
    .optional(),
  ...filters,
});
export type TimelineQuery = z.infer<typeof timelineQuerySchema>;

export const rollupQuerySchema = range;
export type RollupQuery = z.infer<typeof rollupQuerySchema>;

export type ActivityFilters = {
  companyId?: string;
  repositoryId?: string;
  githubAccountId?: string;
};
