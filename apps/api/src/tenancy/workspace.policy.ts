import { Can, Policy } from '@nestjs/authorization';
import type { ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';

const membershipOf = (ctx: ExecutionContext) =>
  [ctx.switchToHttp().getRequest<Request>().membership] as const;

/**
 * Workspace roles. The membership comes from `WorkspaceAccessGuard`, which has
 * already answered 404 to non-members, so these abilities only decide by role.
 */
@Policy()
export class WorkspacePolicy {
  member(user: AuthUser | null, membership?: WorkspaceMembership) {
    return !!user && !!membership && membership.userId === user.id;
  }

  manage(user: AuthUser | null, membership?: WorkspaceMembership) {
    return (
      this.member(user, membership) &&
      (membership!.role === 'OWNER' || membership!.role === 'ADMIN')
    );
  }

  own(user: AuthUser | null, membership?: WorkspaceMembership) {
    return this.member(user, membership) && membership!.role === 'OWNER';
  }
}

/** Any active member of `:workspaceId`. */
export const WorkspaceMember = () =>
  Can(WorkspacePolicy, 'member', membershipOf);
/** OWNER or ADMIN of `:workspaceId`. */
export const WorkspaceAdmin = () =>
  Can(WorkspacePolicy, 'manage', membershipOf);
/** OWNER of `:workspaceId`. */
export const WorkspaceOwner = () => Can(WorkspacePolicy, 'own', membershipOf);
