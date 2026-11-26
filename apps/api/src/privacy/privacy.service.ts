import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { AuditAction, AuditService } from '../audit/audit.service.js';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import { forbidden, notFound } from '../common/error-codes.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma, PrivacyRequest } from '../generated/prisma/client.js';
import { JobName, QueueName, type PrivacyJob } from '../queue/queues.js';
import type {
  DeletionRequest,
  UpdatePrivacySettings,
} from './privacy.schemas.js';

const toRequest = (r: PrivacyRequest, includeResult = false) => ({
  id: r.id,
  kind: r.kind,
  scope: r.scope,
  status: r.status,
  errorCode: r.errorCode,
  completedAt: r.completedAt,
  createdAt: r.createdAt,
  ...(includeResult && r.status === 'COMPLETED' ? { result: r.result } : {}),
});

@Injectable()
export class PrivacyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @InjectQueue(QueueName.PRIVACY) private readonly queue: Queue<PrivacyJob>,
  ) {}

  async settings(m: WorkspaceMembership) {
    const s = await this.prisma.privacySettings.upsert({
      where: { workspaceId: m.workspaceId },
      create: { workspaceId: m.workspaceId },
      update: {},
    });
    return {
      metadataOnlyMode: s.metadataOnlyMode,
      includeReviewComments: s.includeReviewComments,
      retainAnalysisOnRevoke: s.retainAnalysisOnRevoke,
      updatedAt: s.updatedAt,
    };
  }

  async updateSettings(
    user: AuthUser,
    m: WorkspaceMembership,
    body: UpdatePrivacySettings,
    requestId?: string,
  ) {
    await this.prisma.privacySettings.upsert({
      where: { workspaceId: m.workspaceId },
      create: { workspaceId: m.workspaceId, ...body },
      update: body,
    });
    await this.audit.record({
      workspaceId: m.workspaceId,
      actorUserId: user.id,
      action: AuditAction.PRIVACY_SETTINGS_CHANGED,
      entityType: 'privacy_settings',
      entityId: m.workspaceId,
      metadata: body,
      requestId,
    });
    return this.settings(m);
  }

  async requestExport(
    user: AuthUser,
    m: WorkspaceMembership,
    requestId?: string,
  ) {
    const r = await this.prisma.privacyRequest.create({
      data: {
        workspaceId: m.workspaceId,
        requestedByUserId: user.id,
        kind: 'EXPORT',
      },
    });
    await this.audit.record({
      workspaceId: m.workspaceId,
      actorUserId: user.id,
      action: AuditAction.DATA_EXPORT_REQUESTED,
      entityType: 'privacy_request',
      entityId: r.id,
      requestId,
    });
    await this.queue.add(
      JobName.EXPORT_DATA,
      {
        v: 1,
        workspaceId: m.workspaceId,
        privacyRequestId: r.id,
        requestedByUserId: user.id,
      },
      { jobId: `privacy.${r.id}`, attempts: 3 },
    );
    return toRequest(r);
  }

  async getExport(user: AuthUser, m: WorkspaceMembership, id: string) {
    const r = await this.prisma.privacyRequest.findFirst({
      where: {
        id,
        workspaceId: m.workspaceId,
        kind: 'EXPORT',
        requestedByUserId: user.id,
      },
    });
    if (!r) throw notFound('Export not found.');
    return toRequest(r, true);
  }

  /** privacy-and-security.md §11 steps 1–2 here; the worker performs 3–8. */
  async requestDeletion(
    user: AuthUser,
    m: WorkspaceMembership,
    body: DeletionRequest,
    requestId?: string,
  ) {
    if (body.scope === 'WORKSPACE_DATA' && m.role !== 'OWNER')
      throw forbidden('Only an owner can delete workspace data.');
    if (body.scope === 'GITHUB_ACCOUNT') {
      const a = await this.prisma.gitHubAccount.findFirst({
        where: { id: body.githubAccountId, workspaceId: m.workspaceId },
      });
      if (!a) throw notFound('GitHub account not found.');
    }
    const r = await this.prisma.$transaction(async (tx) => {
      const created = await tx.privacyRequest.create({
        data: {
          workspaceId: m.workspaceId,
          requestedByUserId: user.id,
          kind: 'DELETION',
          scope: body as Prisma.InputJsonValue,
        },
      });
      await this.audit.record(
        {
          workspaceId: m.workspaceId,
          actorUserId: user.id,
          action: AuditAction.DELETION_REQUESTED,
          entityType: 'privacy_request',
          entityId: created.id,
          metadata: { scope: body.scope },
          requestId,
        },
        tx,
      );
      // Stop new work immediately (step 3).
      if (body.scope === 'WORKSPACE_DATA') {
        await tx.syncJob.updateMany({
          where: {
            workspaceId: m.workspaceId,
            status: { in: ['QUEUED', 'RUNNING'] },
          },
          data: { cancelRequestedAt: new Date() },
        });
        await tx.repository.updateMany({
          where: { workspaceId: m.workspaceId },
          data: { isSelected: false, aiAnalysisEnabled: false },
        });
      }
      if (body.scope === 'ANALYSES') {
        await tx.codeAnalysis.updateMany({
          where: {
            workspaceId: m.workspaceId,
            status: { in: ['PENDING', 'PROCESSING'] },
          },
          data: {
            status: 'SKIPPED',
            outcome: 'SKIPPED_NO_CONSENT',
            errorCode: 'DELETION_REQUESTED',
          },
        });
      }
      if (body.scope === 'GITHUB_ACCOUNT') {
        await tx.syncJob.updateMany({
          where: {
            workspaceId: m.workspaceId,
            githubAccountId: body.githubAccountId,
            status: { in: ['QUEUED', 'RUNNING'] },
          },
          data: { cancelRequestedAt: new Date() },
        });
      }
      return created;
    });
    await this.queue.add(
      JobName.DELETE_DATA,
      {
        v: 1,
        workspaceId: m.workspaceId,
        privacyRequestId: r.id,
        requestedByUserId: user.id,
      },
      { jobId: `privacy.${r.id}`, attempts: 5 },
    );
    return toRequest(r);
  }

  async getDeletion(m: WorkspaceMembership, id: string) {
    const r = await this.prisma.privacyRequest.findFirst({
      where: { id, workspaceId: m.workspaceId, kind: 'DELETION' },
    });
    if (!r) throw notFound('Deletion request not found.');
    return toRequest(r, true);
  }
}
