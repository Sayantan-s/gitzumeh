import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';
import { idSchema } from '../common/schemas.js';
import { CATEGORIES } from '../code-analysis/analysis.schema.js';

const prIds = z.array(idSchema).min(1).max(50);

export const listAchievementsSchema = paginationSchema.extend({
  status: z.enum(['SUGGESTED', 'APPROVED', 'REJECTED', 'ARCHIVED']).optional(),
  companyId: idSchema.optional(),
});
export type ListAchievements = z.infer<typeof listAchievementsSchema>;

const editable = {
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(4000),
  category: z.enum(CATEGORIES).nullable(),
  technologies: z.array(z.string().trim().min(1).max(80)).max(30),
  resumeBullet: z.string().trim().max(400).nullable(),
  companyId: idSchema.nullable(),
};

export const createAchievementSchema = z.strictObject({
  ...editable,
  category: editable.category.optional(),
  technologies: editable.technologies.optional(),
  resumeBullet: editable.resumeBullet.optional(),
  companyId: editable.companyId.optional(),
  pullRequestIds: prIds,
});
export type CreateAchievement = z.infer<typeof createAchievementSchema>;

export const updateAchievementSchema = z
  .strictObject(editable)
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateAchievement = z.infer<typeof updateAchievementSchema>;

export const mergeSchema = z.strictObject({
  achievementIds: z.array(idSchema).min(1).max(20),
});
export const splitSchema = z.strictObject({
  pullRequestIds: prIds,
  title: z.string().trim().min(1).max(120).optional(),
});
export const evidenceSchema = z.strictObject({ pullRequestIds: prIds });
