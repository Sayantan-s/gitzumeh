import { z } from 'zod';
import { idSchema } from '../common/schemas.js';

export const connectQuerySchema = z.object({
  workspaceId: idSchema,
  accountId: idSchema.optional(), // reconnect an existing identity
});
export type ConnectQuery = z.infer<typeof connectQuerySchema>;

export const callbackQuerySchema = z.object({
  code: z.string().min(1).max(512).optional(),
  state: z.string().min(1).max(512).optional(),
  error: z.string().max(200).optional(),
  installation_id: z.string().max(32).optional(),
  setup_action: z.string().max(32).optional(),
});
export type CallbackQuery = z.infer<typeof callbackQuerySchema>;
