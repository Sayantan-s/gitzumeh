import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';
import { dateSchema, idSchema, timezoneSchema } from '../common/schemas.js';
import { daysBetween } from '../common/dates.js';

export const PERIOD_TYPES = [
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'YEARLY',
] as const;
const MAX_DAYS = {
  DAILY: 1,
  WEEKLY: 7,
  MONTHLY: 31,
  QUARTERLY: 92,
  YEARLY: 366,
} as const;

export const generateSummarySchema = z
  .strictObject({
    periodType: z.enum(PERIOD_TYPES),
    periodStart: dateSchema,
    periodEnd: dateSchema,
    timezone: timezoneSchema,
    companyId: idSchema.nullable().optional(),
  })
  .refine((v) => v.periodStart <= v.periodEnd, {
    message: 'periodStart must not be after periodEnd',
    path: ['periodEnd'],
  })
  .refine(
    (v) =>
      daysBetween(v.periodStart, v.periodEnd) + 1 <= MAX_DAYS[v.periodType],
    { message: 'Period is longer than its type allows', path: ['periodEnd'] },
  );
export type GenerateSummary = z.infer<typeof generateSummarySchema>;

export const listSummariesSchema = paginationSchema.extend({
  periodType: z.enum(PERIOD_TYPES).optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  companyId: idSchema.optional(),
});
export type ListSummaries = z.infer<typeof listSummariesSchema>;

export const editSummarySchema = z.strictObject({
  content: z.object({
    headline: z.string().max(300),
    summary: z.string().max(10_000),
    highlights: z
      .array(
        z.object({
          text: z.string().max(1000),
          pullRequestIds: z.array(idSchema).max(50).default([]),
        }),
      )
      .max(30),
  }),
});
export type EditSummary = z.infer<typeof editSummarySchema>;

/** What the model may return for a period narrative. */
export const SummaryNarrativeSchema = z.object({
  headline: z.string().max(200),
  summary: z.string().max(4000),
  highlights: z
    .array(
      z.object({
        text: z.string().max(600),
        pullRequestIds: z.array(z.string().max(64)).max(20),
      }),
    )
    .max(12),
  themes: z.array(z.string().max(80)).max(10),
});
export type SummaryNarrative = z.infer<typeof SummaryNarrativeSchema>;
