import type { MembershipRole } from '../generated/prisma/enums.js';

/** The caller, as resolved from a Better Auth session on every request. */
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

export interface AuthSession {
  id: string;
  expiresAt: Date;
}

/** The caller's active membership in the workspace named by `:workspaceId`. */
export interface WorkspaceMembership {
  id: string;
  workspaceId: string;
  userId: string;
  role: MembershipRole;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser | null;
    authSession?: AuthSession | null;
    membership?: WorkspaceMembership;
  }
}
