import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { ConsentScope } from '../generated/prisma/enums.js';
import { CONSENT_POLICY } from './consent-policy.js';

/** Consent checks used by the API and, immediately before every provider call, by workers. */
@Injectable()
export class ConsentCoreService {
  constructor(private readonly prisma: PrismaService) {}

  /** The user's active consent for `scope` under the current policy version, or null. */
  async active(workspaceId: string, userId: string, scope: ConsentScope) {
    const latest = await this.prisma.aIConsent.findFirst({
      where: { workspaceId, userId, scope },
      orderBy: { createdAt: 'desc' },
    });
    if (
      !latest ||
      latest.status !== 'GRANTED' ||
      latest.policyVersion !== CONSENT_POLICY.version
    )
      return null;
    return latest;
  }

  /** Re-check by id: the consent recorded on a job must still be the active one. */
  async stillActive(workspaceId: string, consentId: string) {
    const c = await this.prisma.aIConsent.findFirst({
      where: { id: consentId, workspaceId },
    });
    if (
      !c ||
      c.status !== 'GRANTED' ||
      c.policyVersion !== CONSENT_POLICY.version
    )
      return false;
    const newer = await this.prisma.aIConsent.findFirst({
      where: {
        workspaceId,
        userId: c.userId,
        scope: c.scope,
        createdAt: { gt: c.createdAt },
      },
    });
    return !newer;
  }
}
