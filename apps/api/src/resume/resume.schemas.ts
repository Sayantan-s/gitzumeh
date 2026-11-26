import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';
import { idSchema } from '../common/schemas.js';

export const generateResumeSchema = z.strictObject({
  title: z.string().trim().min(1).max(120).optional(),
  targetRole: z.string().trim().min(1).max(120).optional(),
  companyIds: z.array(idSchema).max(20).optional(),
  achievementIds: z.array(idSchema).max(200).optional(),
  format: z.enum(['MARKDOWN']).default('MARKDOWN'),
});
export type GenerateResume = z.infer<typeof generateResumeSchema>;

export const updateResumeSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(120),
    targetRole: z.string().trim().max(120).nullable(),
    bullets: z
      .array(
        z.strictObject({
          id: idSchema,
          text: z.string().trim().min(1).max(400).optional(),
          sortOrder: z.number().int().min(0).max(10_000).optional(),
          remove: z.boolean().optional(),
        }),
      )
      .max(200),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateResume = z.infer<typeof updateResumeSchema>;

export const exportResumeSchema = z.strictObject({
  format: z.enum(['MARKDOWN', 'PDF']).default('MARKDOWN'),
});
export const listResumesSchema = paginationSchema;

export const ResumeBulletsSchema = z.object({
  bullets: z
    .array(
      z.object({
        achievementId: z.string().max(64),
        text: z.string().max(300),
      }),
    )
    .max(60),
});
export type ResumeBulletsOutput = z.infer<typeof ResumeBulletsSchema>;
