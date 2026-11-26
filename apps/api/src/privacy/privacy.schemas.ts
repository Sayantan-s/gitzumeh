import { z } from 'zod';
import { idSchema } from '../common/schemas.js';

export const updatePrivacySettingsSchema = z
  .strictObject({
    metadataOnlyMode: z.boolean(),
    includeReviewComments: z.boolean(),
    retainAnalysisOnRevoke: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdatePrivacySettings = z.infer<typeof updatePrivacySettingsSchema>;

export const deletionRequestSchema = z.discriminatedUnion('scope', [
  z.strictObject({ scope: z.literal('WORKSPACE_DATA') }),
  z.strictObject({
    scope: z.literal('GITHUB_ACCOUNT'),
    githubAccountId: idSchema,
  }),
  z.strictObject({ scope: z.literal('ANALYSES') }),
]);
export type DeletionRequest = z.infer<typeof deletionRequestSchema>;
