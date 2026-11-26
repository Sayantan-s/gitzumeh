import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { workspaceNotFound } from '../common/error-codes.js';
import { PrismaService } from '../database/prisma.service.js';

const ID = /^[\w-]{1,64}$/;

/**
 * Global guard that runs after the session guard. On any route with a
 * `:workspaceId` param, it loads the caller's ACTIVE membership in a non-archived
 * workspace and attaches it to the request. Without one, the answer is 404
 * WORKSPACE_NOT_FOUND, so a guessed id never reveals that a workspace exists.
 * Role checks happen next, in `WorkspacePolicy` via `@Can()`.
 */
@Injectable()
export class WorkspaceAccessGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<Request>();
    const workspaceId = (req.params as Record<string, string | undefined>)
      ?.workspaceId;
    if (workspaceId === undefined) return true;
    if (!req.user) return true; // unauthenticated: authorization answers 401
    if (!ID.test(workspaceId)) throw workspaceNotFound();

    const membership = await this.prisma.membership.findFirst({
      where: {
        workspaceId,
        userId: req.user.id,
        status: 'ACTIVE',
        workspace: { archivedAt: null },
      },
      select: { id: true, workspaceId: true, userId: true, role: true },
    });
    if (!membership) throw workspaceNotFound();
    req.membership = membership;
    return true;
  }
}
