import { z } from 'zod';
import { timezoneSchema } from '../common/schemas.js';

export const updateMeSchema = z
  .strictObject({
    displayName: z.string().trim().min(1).max(100).nullable(),
    avatarUrl: z.url().max(2048).nullable(),
    timezone: timezoneSchema,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateMe = z.infer<typeof updateMeSchema>;
