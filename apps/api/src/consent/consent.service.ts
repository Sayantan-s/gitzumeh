import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { AuditAction, AuditService } from '../audit/audit.service.js';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import {
  conflict,
  ErrorCode,
  invalidState,
  notFound,
} from '../common/error-codes.js';
import { PrismaService } from '../database/prisma.service.js';
import type { AIConsent, ConsentScope } from '../generated/prisma/client.js';
import { QueueName } from '../queue/queues.js';
import { ConsentCoreService } from './consent-core.service.js';
import { CONSENT_POLICY } from './consent-policy.js';

const toConsent = (c: AIConsent) => ({
  id: c.id,
  scope: c.scope,
  status: c.status,
  policyVersion: c.policyVersion,
  current: c.status === 'GRANTED' && c.policyVersion === CONSENT_POLICY.version,
  grantedAt: c.grantedAt,
  revokedAt: c.revokedAt,
});

/** Explicit, scope-specific, versioned, revocable consent (api-contracts.md §10). Consent is per user. */
@Injectable()
export class ConsentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: ConsentCoreService,
    private readonly audit: AuditService,
    @InjectQueue(QueueName.CODE_ANALYSIS) private readonly analysisQueue: Queue,
  ) {}

  policy() {
    return {
      ...CONSENT_POLICY,
      revocation:
        'Revoking stops all future processing at once and cancels queued work. Unless the workspace keeps analyses on revocation (privacy settings), analyses produced under the revoked consent are deleted.',
    };
  }

  async list(user: AuthUser, m: WorkspaceMembership) {
    const rows = await this.prisma.aIConsent.findMany({
      where: { workspaceId: m.workspaceId, userId: user.id },
      orderBy: { createdAt: 'desc' },
    });
    const latestPerScope = new Map<ConsentScope, AIConsent>();
    for (const r of rows)
      if (!latestPerScope.has(r.scope)) latestPerScope.set(r.scope, r);
    return {
      policyVersion: CONSENT_POLICY.version,
      consents: [...latestPerScope.values()].map(toConsent),
      history: rows.map(toConsent),
    };
  }

  async grant(
    user: AuthUser,
    m: WorkspaceMembership,
    scope: ConsentScope,
    policyVersion: string,
    requestId?: string,
  ) {
    if (policyVersion !== CONSENT_POLICY.version) {
      throw conflict(
        'The consent policy has changed. Review the current policy before granting consent.',
        ErrorCode.CONFLICT,
        { currentPolicyVersion: CONSENT_POLICY.version },
      );
    }
    const existing = await this.core.active(m.workspaceId, user.id, scope);
    if (existing) return toConsent(existing);
    const c = await this.prisma.$transaction(async (tx) => {
      const created = await tx.aIConsent.create({
        data: {
          workspaceId: m.workspaceId,
          userId: user.id,
          scope,
          status: 'GRANTED',
          policyVersion,
          grantedAt: new Date(),
        },
      });
      await this.audit.record(
        {
          workspaceId: m.workspaceId,
          actorUserId: user.id,
          action: AuditAction.CONSENT_GRANTED,
          entityType: 'consent',
          entityId: created.id,
          metadata: { scope, policyVersion },
          requestId,
        },
        tx,
      );
      return created;
    });
    return toConsent(c);
  }

  async revoke(
    user: AuthUser,
    m: WorkspaceMembership,
    consentId: string,
    requestId?: string,
  ) {
    const c = await this.prisma.aIConsent.findFirst({
      where: { id: consentId, workspaceId: m.workspaceId, userId: user.id },
    });
    if (!c) throw notFound('Consent not found.');
    if (c.status === 'REVOKED')
      throw invalidState('This consent is already revoked.');
    const settings = await this.prisma.privacySettings.findUnique({
      where: { workspaceId: m.workspaceId },
    });

    const pending = await this.prisma.codeAnalysis.findMany({
      where: {
        workspaceId: m.workspaceId,
        consentId: c.id,
        status: { in: ['PENDING', 'PROCESSING'] },
      },
      select: { id: true },
    });
    const result = await this.prisma.$transaction(async (tx) => {
      const revoked = await tx.aIConsent.update({
        where: { id: c.id },
        data: { status: 'REVOKED', revokedAt: new Date() },
      });
      // Workers re-check consent before every provider call; this also stops queued work.
      await tx.codeAnalysis.updateMany({
        where: { id: { in: pending.map((p) => p.id) } },
        data: {
          status: 'SKIPPED',
          outcome: 'SKIPPED_NO_CONSENT',
          errorCode: 'SKIPPED_NO_CONSENT',
        },
      });
      let deleted = 0;
      if (
        !settings?.retainAnalysisOnRevoke &&
        (c.scope === 'PR_DIFF_ANALYSIS' || c.scope === 'PR_METADATA_ANALYSIS')
      ) {
        deleted = (
          await tx.codeAnalysis.deleteMany({
            where: {
              workspaceId: m.workspaceId,
              consentId: c.id,
              status: { in: ['COMPLETED', 'FAILED', 'SKIPPED'] },
            },
          })
        ).count;
      }
      await this.audit.record(
        {
          workspaceId: m.workspaceId,
          actorUserId: user.id,
          action: AuditAction.CONSENT_REVOKED,
          entityType: 'consent',
          entityId: c.id,
          metadata: {
            scope: c.scope,
            cancelled: pending.length,
            deletedAnalyses: deleted,
          },
          requestId,
        },
        tx,
      );
      return { revoked, deleted };
    });
    for (const p of pending)
      await (
        await this.analysisQueue.getJob(`analysis.${p.id}`)
      )
        ?.remove()
        .catch(() => undefined);
    return {
      ...toConsent(result.revoked),
      cancelledAnalyses: pending.length,
      deletedAnalyses: result.deleted,
    };
  }
}
