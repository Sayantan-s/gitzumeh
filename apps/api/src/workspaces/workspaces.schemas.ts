import { z } from 'zod';

export const createWorkspaceSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
});
export type CreateWorkspace = z.infer<typeof createWorkspaceSchema>;

export const updateWorkspaceSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
});
export type UpdateWorkspace = z.infer<typeof updateWorkspaceSchema>;

export const inviteMemberSchema = z.strictObject({
  email: z
    .email()
    .max(320)
    .transform((e) => e.toLowerCase()),
  role: z.enum(['ADMIN', 'MEMBER']).default('MEMBER'),
});
export type InviteMember = z.infer<typeof inviteMemberSchema>;

export const acceptInvitationSchema = z.strictObject({
  token: z.string().min(20).max(200),
});

export const updateMemberSchema = z.strictObject({
  role: z.enum(['OWNER', 'ADMIN', 'MEMBER']),
});
export type UpdateMember = z.infer<typeof updateMemberSchema>;
