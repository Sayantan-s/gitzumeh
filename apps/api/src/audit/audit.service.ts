import { Injectable, Logger } from '@nestjs/common';
import { PrismaService, type Tx } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';

export const AuditAction = {
  WORKSPACE_CREATED: 'workspace.created',
  WORKSPACE_UPDATED: 'workspace.updated',
  WORKSPACE_DELETED: 'workspace.deleted',
  MEMBER_INVITED: 'membership.invited',
  MEMBER_JOINED: 'membership.joined',
  MEMBER_ROLE_CHANGED: 'membership.role_changed',
  MEMBER_REMOVED: 'membership.removed',
  MEMBER_LEFT: 'membership.left',
  GITHUB_CONNECTED: 'github.connected',
  GITHUB_REAUTHORIZED: 'github.reauthorized',
  GITHUB_DISCONNECTED: 'github.disconnected',
  GITHUB_REAUTH_REQUIRED: 'github.reauth_required',
  REPOSITORY_SELECTED: 'repository.selected',
  REPOSITORY_DESELECTED: 'repository.deselected',
  REPOSITORY_AI_CHANGED: 'repository.ai_changed',
  CONSENT_GRANTED: 'consent.granted',
  CONSENT_REVOKED: 'consent.revoked',
  PRIVACY_SETTINGS_CHANGED: 'privacy.settings_changed',
  DATA_EXPORT_REQUESTED: 'privacy.export_requested',
  DATA_EXPORT_COMPLETED: 'privacy.export_completed',
  DELETION_REQUESTED: 'privacy.deletion_requested',
  DELETION_COMPLETED: 'privacy.deletion_completed',
  ACHIEVEMENT_APPROVED: 'achievement.approved',
  ACHIEVEMENT_REJECTED: 'achievement.rejected',
} as const;
export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];

export interface AuditEntry {
  workspaceId: string;
  actorUserId?: string | null;
  action: AuditAction;
  entityType: string;
  entityId?: string | null;
  /** Never secrets, tokens or source code. */
  metadata?: Record<string, unknown>;
  requestId?: string | null;
}

/** Append-only security and domain audit records (privacy-and-security.md §10). */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AuditEntry, tx?: Tx) {
    const db = tx ?? this.prisma;
    await db.auditLog.create({
      data: {
        workspaceId: entry.workspaceId,
        actorUserId: entry.actorUserId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        metadata: (entry.metadata ?? undefined) as
          Prisma.InputJsonValue | undefined,
        requestId: entry.requestId ?? null,
      },
    });
    this.logger.log('audit', {
      action: entry.action,
      workspaceId: entry.workspaceId,
      entityType: entry.entityType,
      entityId: entry.entityId,
    });
  }
}
