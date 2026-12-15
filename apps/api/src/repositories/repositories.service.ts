import { Injectable } from '@nestjs/common';
import { AuditAction, AuditService } from '../audit/audit.service.js';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import { notFound } from '../common/error-codes.js';
import { idCursorArgs, toPage } from '../common/pagination.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type {
  ListRepositories,
  UpdateRepository,
} from './repositories.schemas.js';
import { toRepositoryResponse } from './repository.mapper.js';

@Injectable()
export class RepositoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(m: WorkspaceMembership, q: ListRepositories) {
    const where: Prisma.RepositoryWhereInput = {
      workspaceId: m.workspaceId,
      archivedAt: null,
      ...(q.isSelected !== undefined ? { isSelected: q.isSelected } : {}),
      ...(q.githubAccountId
        ? {
            access: {
              some: { githubAccountId: q.githubAccountId, revokedAt: null },
            },
          }
        : {}),
      ...(q.companyId
        ? { companyMappings: { some: { companyId: q.companyId } } }
        : {}),
      ...(q.search
        ? { fullName: { contains: q.search, mode: 'insensitive' } }
        : {}),
    };
    const rows = await this.prisma.repository.findMany({
      where,
      // Your own work first: forks and archived repositories sink to the bottom,
      // and within each group the most recently pushed comes first.
      orderBy: [
        { isFork: 'asc' },
        { isArchived: 'asc' },
        { pushedAtGithub: { sort: 'desc', nulls: 'last' } },
        { id: 'asc' },
      ],
      ...idCursorArgs(q),
    });
    return toPage(rows, q.limit).map(toRepositoryResponse);
  }

  async get(m: WorkspaceMembership, repositoryId: string) {
    const repo = await this.prisma.repository.findFirst({
      where: { id: repositoryId, workspaceId: m.workspaceId, archivedAt: null },
      include: {
        access: {
          where: { revokedAt: null },
          select: { githubAccountId: true, lastSeenAt: true },
        },
        companyMappings: {
          select: { id: true, companyId: true, validFrom: true, validTo: true },
        },
        _count: { select: { pullRequests: true } },
      },
    });
    if (!repo) throw notFound('Repository not found.');
    return {
      ...toRepositoryResponse(repo),
      accessibleThrough: repo.access,
      companies: repo.companyMappings,
      pullRequestCount: repo._count.pullRequests,
    };
  }

  async update(
    user: AuthUser,
    m: WorkspaceMembership,
    repositoryId: string,
    body: UpdateRepository,
    requestId?: string,
  ) {
    const repo = await this.prisma.repository.findFirst({
      where: { id: repositoryId, workspaceId: m.workspaceId, archivedAt: null },
    });
    if (!repo) throw notFound('Repository not found.');
    const updated = await this.prisma.$transaction(async (tx) => {
      const r = await tx.repository.update({
        where: { id: repo.id },
        data: body,
      });
      if (
        body.isSelected !== undefined &&
        body.isSelected !== repo.isSelected
      ) {
        await this.audit.record(
          {
            workspaceId: m.workspaceId,
            actorUserId: user.id,
            action: body.isSelected
              ? AuditAction.REPOSITORY_SELECTED
              : AuditAction.REPOSITORY_DESELECTED,
            entityType: 'repository',
            entityId: repo.id,
            metadata: { fullName: repo.fullName },
            requestId,
          },
          tx,
        );
      }
      if (
        body.aiAnalysisEnabled !== undefined &&
        body.aiAnalysisEnabled !== repo.aiAnalysisEnabled
      ) {
        await this.audit.record(
          {
            workspaceId: m.workspaceId,
            actorUserId: user.id,
            action: AuditAction.REPOSITORY_AI_CHANGED,
            entityType: 'repository',
            entityId: repo.id,
            metadata: { enabled: body.aiAnalysisEnabled },
            requestId,
          },
          tx,
        );
      }
      return r;
    });
    return toRepositoryResponse(updated);
  }
}
