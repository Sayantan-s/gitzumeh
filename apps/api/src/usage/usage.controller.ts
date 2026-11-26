import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { WorkspaceMembership } from '../auth/auth.types.js';
import { CurrentMembership } from '../auth/current-user.decorator.js';
import {
  idCursorArgs,
  paginationSchema,
  toPage,
} from '../common/pagination.js';
import { idSchema } from '../common/schemas.js';
import { PrismaService } from '../database/prisma.service.js';
import {
  WorkspaceAdmin,
  WorkspaceMember,
} from '../tenancy/workspace.policy.js';
import { UsageService } from './usage.service.js';

const auditQuery = paginationSchema.extend({
  entityType: z.string().max(64).optional(),
  entityId: idSchema.optional(),
  action: z.string().max(64).optional(),
});

@ApiTags('usage', 'audit')
@Controller('workspaces/:workspaceId')
export class UsageController {
  constructor(
    private readonly usage: UsageService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('usage')
  @WorkspaceMember()
  get(@CurrentMembership() m: WorkspaceMembership) {
    return this.usage.monthToDate(m.workspaceId);
  }

  /** Owners and admins only; members don't see security details. */
  @Get('audit-logs')
  @WorkspaceAdmin()
  async audit(
    @CurrentMembership() m: WorkspaceMembership,
    @Query({ schema: auditQuery }) q: z.infer<typeof auditQuery>,
  ) {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        workspaceId: m.workspaceId,
        ...(q.entityType ? { entityType: q.entityType } : {}),
        ...(q.entityId ? { entityId: q.entityId } : {}),
        ...(q.action ? { action: q.action } : {}),
      },
      orderBy: { id: 'desc' },
      ...idCursorArgs(q),
    });
    return toPage(rows, q.limit).map((a) => ({
      id: a.id,
      action: a.action,
      actorUserId: a.actorUserId,
      entityType: a.entityType,
      entityId: a.entityId,
      metadata: a.metadata,
      requestId: a.requestId,
      createdAt: a.createdAt,
    }));
  }
}
