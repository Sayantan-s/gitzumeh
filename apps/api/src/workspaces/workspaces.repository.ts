import { Injectable } from '@nestjs/common';
import { PrismaService, type Tx } from '../database/prisma.service.js';

@Injectable()
export class WorkspacesRepository {
  constructor(private readonly prisma: PrismaService) {}

  listForUser(userId: string) {
    return this.prisma.membership.findMany({
      where: { userId, status: 'ACTIVE', workspace: { archivedAt: null } },
      include: { workspace: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  findActive(workspaceId: string) {
    return this.prisma.workspace.findFirst({
      where: { id: workspaceId, archivedAt: null },
    });
  }

  listMembers(workspaceId: string) {
    return this.prisma.membership.findMany({
      where: { workspaceId, status: { in: ['ACTIVE', 'SUSPENDED'] } },
      include: {
        user: { select: { id: true, email: true, name: true, image: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  findMember(workspaceId: string, membershipId: string, tx?: Tx) {
    return (tx ?? this.prisma).membership.findFirst({
      where: { id: membershipId, workspaceId },
    });
  }

  /**
   * Locks the workspace's active OWNER rows for the rest of the transaction, so two
   * concurrent demotions/removals can't both see "another owner remains".
   */
  async lockOwners(tx: Tx, workspaceId: string): Promise<string[]> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Membership"
      WHERE "workspaceId" = ${workspaceId} AND role = 'OWNER' AND status = 'ACTIVE'
      FOR UPDATE`;
    return rows.map((r) => r.id);
  }
}
