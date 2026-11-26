import { Injectable, Logger } from '@nestjs/common';
import { AuditAction, AuditService } from '../audit/audit.service.js';
import { slugify } from '../common/slug.js';
import { PrismaService } from '../database/prisma.service.js';

/**
 * Runs once per new Better Auth user: creates the application profile and a
 * personal workspace the user owns. Idempotent, so a retried hook is harmless.
 */
@Injectable()
export class OnboardingService {
  private readonly logger = new Logger(OnboardingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async onUserCreated(user: {
    id: string;
    name: string;
    email: string;
    image?: string | null;
  }) {
    const existing = await this.prisma.membership.findFirst({
      where: {
        userId: user.id,
        role: 'OWNER',
        workspace: { type: 'PERSONAL' },
      },
    });
    if (existing) return;
    await this.prisma.$transaction(async (tx) => {
      await tx.userProfile.upsert({
        where: { id: user.id },
        create: {
          id: user.id,
          displayName: user.name || null,
          avatarUrl: user.image ?? null,
        },
        update: {},
      });
      const name = user.name
        ? `${user.name}'s workspace`
        : 'Personal workspace';
      const workspace = await tx.workspace.create({
        data: {
          name,
          slug: slugify(user.name || user.email.split('@')[0]),
          type: 'PERSONAL',
          memberships: {
            create: {
              userId: user.id,
              role: 'OWNER',
              status: 'ACTIVE',
              joinedAt: new Date(),
            },
          },
        },
      });
      await this.audit.record(
        {
          workspaceId: workspace.id,
          actorUserId: user.id,
          action: AuditAction.WORKSPACE_CREATED,
          entityType: 'workspace',
          entityId: workspace.id,
          metadata: { personal: true },
        },
        tx,
      );
    });
    this.logger.log('Onboarded user', { userId: user.id });
  }
}
