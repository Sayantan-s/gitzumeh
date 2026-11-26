import { Injectable } from '@nestjs/common';
import { AuditAction, AuditService } from '../audit/audit.service.js';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import {
  badRequest,
  conflict,
  invalidState,
  notFound,
} from '../common/error-codes.js';
import { idCursorArgs, toPage } from '../common/pagination.js';
import { PrismaService, type Tx } from '../database/prisma.service.js';
import type { Achievement, Prisma } from '../generated/prisma/client.js';
import type {
  CreateAchievement,
  ListAchievements,
  UpdateAchievement,
} from './achievements.schemas.js';
import { AchievementCompanyResolver } from './company-resolver.service.js';

type WithEvidence = Achievement & {
  evidence: {
    pullRequestId: string;
    relationship: string;
    pullRequest: {
      id: string;
      number: number;
      title: string;
      htmlUrl: string;
      mergedAtGithub: Date | null;
      repository: { fullName: string };
    };
  }[];
};

const include = {
  evidence: {
    select: {
      pullRequestId: true,
      relationship: true,
      pullRequest: {
        select: {
          id: true,
          number: true,
          title: true,
          htmlUrl: true,
          mergedAtGithub: true,
          repository: { select: { fullName: true } },
        },
      },
    },
  },
} satisfies Prisma.AchievementInclude;

export function toAchievementResponse(a: WithEvidence) {
  return {
    id: a.id,
    title: a.title,
    description: a.description,
    category: a.category,
    technologies: a.technologies,
    resumeBullet: a.resumeBullet,
    status: a.status,
    source: a.source,
    userEdited: a.userEdited,
    confidence: a.confidence,
    companyId: a.companyId,
    approvedAt: a.approvedAt,
    approvedByUserId: a.approvedByUserId,
    provenance: {
      createdBy: a.createdBy,
      model: a.model,
      promptVersion: a.promptVersion,
    },
    evidence: a.evidence.map((e) => ({
      pullRequestId: e.pullRequestId,
      relationship: e.relationship,
      number: e.pullRequest.number,
      title: e.pullRequest.title,
      repository: e.pullRequest.repository.fullName,
      mergedAt: e.pullRequest.mergedAtGithub,
      htmlUrl: e.pullRequest.htmlUrl,
    })),
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}

const ACTIVE = ['SUGGESTED', 'APPROVED'] as const;

@Injectable()
export class AchievementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly companies: AchievementCompanyResolver,
    private readonly audit: AuditService,
  ) {}

  async list(m: WorkspaceMembership, q: ListAchievements) {
    const rows = await this.prisma.achievement.findMany({
      where: {
        workspaceId: m.workspaceId,
        status: q.status ?? { in: [...ACTIVE] },
        ...(q.companyId ? { companyId: q.companyId } : {}),
      },
      orderBy: { id: 'desc' },
      include,
      ...idCursorArgs(q),
    });
    return toPage(rows, q.limit).map(toAchievementResponse);
  }

  async get(m: WorkspaceMembership, id: string) {
    return toAchievementResponse(await this.find(m.workspaceId, id));
  }

  async create(
    user: AuthUser,
    m: WorkspaceMembership,
    body: CreateAchievement,
  ) {
    const prIds = [...new Set(body.pullRequestIds)];
    return this.prisma.$transaction(async (tx) => {
      await this.assertPullRequests(tx, m.workspaceId, prIds, []);
      if (body.companyId)
        await this.assertCompany(m.workspaceId, body.companyId, prIds);
      const a = await tx.achievement.create({
        data: {
          workspaceId: m.workspaceId,
          title: body.title,
          description: body.description,
          category: body.category ?? null,
          technologies: body.technologies ?? [],
          resumeBullet: body.resumeBullet ?? null,
          companyId: body.companyId ?? null,
          source: 'USER',
          userEdited: true,
          createdBy: user.id,
          evidence: {
            create: prIds.map((pullRequestId) => ({
              workspaceId: m.workspaceId,
              pullRequestId,
            })),
          },
        },
        include,
      });
      return toAchievementResponse(a);
    });
  }

  async update(m: WorkspaceMembership, id: string, body: UpdateAchievement) {
    const a = await this.find(m.workspaceId, id);
    if (a.status === 'ARCHIVED')
      throw invalidState('Archived achievements cannot be edited.');
    if (body.companyId)
      await this.assertCompany(
        m.workspaceId,
        body.companyId,
        a.evidence.map((e) => e.pullRequestId),
      );
    const updated = await this.prisma.achievement.update({
      where: { id: a.id },
      data: { ...body, userEdited: true },
      include,
    });
    return toAchievementResponse(updated);
  }

  async approve(
    user: AuthUser,
    m: WorkspaceMembership,
    id: string,
    requestId?: string,
  ) {
    const a = await this.find(m.workspaceId, id);
    if (a.status !== 'SUGGESTED' && a.status !== 'REJECTED')
      throw invalidState(
        `An ${a.status.toLowerCase()} achievement cannot be approved.`,
      );
    if (a.companyId)
      await this.assertCompany(
        m.workspaceId,
        a.companyId,
        a.evidence.map((e) => e.pullRequestId),
      );
    return this.prisma.$transaction(async (tx) => {
      await this.assertPullRequests(
        tx,
        m.workspaceId,
        a.evidence.map((e) => e.pullRequestId),
        [a.id],
      );
      const updated = await tx.achievement.update({
        where: { id: a.id },
        data: {
          status: 'APPROVED',
          approvedByUserId: user.id,
          approvedAt: new Date(),
        },
        include,
      });
      await this.audit.record(
        {
          workspaceId: m.workspaceId,
          actorUserId: user.id,
          action: AuditAction.ACHIEVEMENT_APPROVED,
          entityType: 'achievement',
          entityId: a.id,
          requestId,
        },
        tx,
      );
      return toAchievementResponse(updated);
    });
  }

  async reject(
    user: AuthUser,
    m: WorkspaceMembership,
    id: string,
    requestId?: string,
  ) {
    const a = await this.find(m.workspaceId, id);
    if (a.status !== 'SUGGESTED' && a.status !== 'APPROVED')
      throw invalidState(
        `An ${a.status.toLowerCase()} achievement cannot be rejected.`,
      );
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.achievement.update({
        where: { id: a.id },
        data: { status: 'REJECTED', approvedAt: null, approvedByUserId: null },
        include,
      });
      await this.audit.record(
        {
          workspaceId: m.workspaceId,
          actorUserId: user.id,
          action: AuditAction.ACHIEVEMENT_REJECTED,
          entityType: 'achievement',
          entityId: a.id,
          requestId,
        },
        tx,
      );
      return toAchievementResponse(updated);
    });
  }

  /** Moves the evidence of other achievements into this one and archives them. */
  async merge(m: WorkspaceMembership, id: string, sourceIds: string[]) {
    const target = await this.find(m.workspaceId, id);
    if (!ACTIVE.includes(target.status as (typeof ACTIVE)[number]))
      throw invalidState('Only active achievements can be merged into.');
    const ids = [...new Set(sourceIds)].filter((s) => s !== id);
    if (ids.length === 0)
      throw badRequest('Choose at least one other achievement to merge.');
    const sources = await this.prisma.achievement.findMany({
      where: {
        id: { in: ids },
        workspaceId: m.workspaceId,
        status: { in: [...ACTIVE] },
      },
      include,
    });
    if (sources.length !== ids.length) throw notFound('Achievement not found.');
    const prIds = [
      ...new Set(
        [...target.evidence, ...sources.flatMap((s) => s.evidence)].map(
          (e) => e.pullRequestId,
        ),
      ),
    ];
    if (target.companyId)
      await this.assertCompany(m.workspaceId, target.companyId, prIds);
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.achievement.updateMany({
        where: { id: { in: ids } },
        data: { status: 'ARCHIVED' },
      });
      await tx.achievementEvidence.deleteMany({
        where: { achievementId: { in: ids } },
      });
      await tx.achievementEvidence.createMany({
        data: prIds.map((pullRequestId) => ({
          workspaceId: m.workspaceId,
          achievementId: id,
          pullRequestId,
        })),
        skipDuplicates: true,
      });
      const technologies = [
        ...new Set([target, ...sources].flatMap((a) => a.technologies)),
      ].slice(0, 30);
      return tx.achievement.update({
        where: { id },
        data: { technologies, userEdited: true, groupingKey: null },
        include,
      });
    });
    return toAchievementResponse(updated);
  }

  /** Moves some PRs out into a new achievement. */
  async split(
    user: AuthUser,
    m: WorkspaceMembership,
    id: string,
    pullRequestIds: string[],
    title?: string,
  ) {
    const source = await this.find(m.workspaceId, id);
    if (!ACTIVE.includes(source.status as (typeof ACTIVE)[number]))
      throw invalidState('Only active achievements can be split.');
    const moving = new Set(pullRequestIds);
    const current = source.evidence.map((e) => e.pullRequestId);
    if (![...moving].every((p) => current.includes(p)))
      throw badRequest(
        'Every pull request to split out must belong to this achievement.',
      );
    if (moving.size >= current.length)
      throw badRequest(
        'Leave at least one pull request in the original achievement.',
      );
    const moved = source.evidence.filter((e) => moving.has(e.pullRequestId));
    return this.prisma.$transaction(async (tx) => {
      await tx.achievementEvidence.deleteMany({
        where: { achievementId: id, pullRequestId: { in: [...moving] } },
      });
      await tx.achievement.update({
        where: { id },
        data: { userEdited: true, groupingKey: null },
      });
      const created = await tx.achievement.create({
        data: {
          workspaceId: m.workspaceId,
          companyId: source.companyId,
          title: title ?? moved[0].pullRequest.title.slice(0, 120),
          description: moved
            .map((e) => `#${e.pullRequest.number} ${e.pullRequest.title}`)
            .join('; ')
            .slice(0, 4000),
          category: source.category,
          technologies: source.technologies,
          source: 'USER',
          userEdited: true,
          createdBy: user.id,
          evidence: {
            create: [...moving].map((pullRequestId) => ({
              workspaceId: m.workspaceId,
              pullRequestId,
            })),
          },
        },
        include,
      });
      return {
        original: toAchievementResponse(
          await tx.achievement.findUniqueOrThrow({ where: { id }, include }),
        ),
        created: toAchievementResponse(created),
      };
    });
  }

  async replaceEvidence(
    m: WorkspaceMembership,
    id: string,
    pullRequestIds: string[],
  ) {
    const a = await this.find(m.workspaceId, id);
    if (a.status === 'ARCHIVED')
      throw invalidState('Archived achievements cannot be edited.');
    const prIds = [...new Set(pullRequestIds)];
    if (a.companyId)
      await this.assertCompany(m.workspaceId, a.companyId, prIds);
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.assertPullRequests(tx, m.workspaceId, prIds, [a.id]);
      await tx.achievementEvidence.deleteMany({
        where: { achievementId: a.id },
      });
      await tx.achievementEvidence.createMany({
        data: prIds.map((pullRequestId) => ({
          workspaceId: m.workspaceId,
          achievementId: a.id,
          pullRequestId,
        })),
      });
      return tx.achievement.update({
        where: { id: a.id },
        data: { userEdited: true, groupingKey: null },
        include,
      });
    });
    return toAchievementResponse(updated);
  }

  /**
   * PRs must belong to the workspace, and a PR may support only one active
   * achievement at a time (no duplicate or contradictory groups).
   */
  private async assertPullRequests(
    tx: Tx,
    workspaceId: string,
    prIds: string[],
    excludeAchievementIds: string[],
  ) {
    const found = await tx.pullRequest.count({
      where: { workspaceId, id: { in: prIds } },
    });
    if (found !== prIds.length) throw notFound('Pull request not found.');
    const clash = await tx.achievementEvidence.findFirst({
      where: {
        workspaceId,
        pullRequestId: { in: prIds },
        achievementId: { notIn: excludeAchievementIds },
        achievement: { status: 'APPROVED' },
      },
      select: { achievementId: true, pullRequestId: true },
    });
    if (clash)
      throw conflict(
        'A pull request already supports another approved achievement.',
        'CONFLICT',
        {
          achievementId: clash.achievementId,
          pullRequestId: clash.pullRequestId,
        },
      );
    // Suggestions that overlap lose those PRs to the user's decision.
    await tx.achievementEvidence.deleteMany({
      where: {
        workspaceId,
        pullRequestId: { in: prIds },
        achievementId: { notIn: excludeAchievementIds },
        achievement: { status: 'SUGGESTED', userEdited: false },
      },
    });
  }

  private async assertCompany(
    workspaceId: string,
    companyId: string,
    prIds: string[],
  ) {
    const company = await this.prisma.company.findFirst({
      where: { id: companyId, workspaceId, archivedAt: null },
    });
    if (!company) throw notFound('Company not found.');
    if (!(await this.companies.allowed(workspaceId, companyId, prIds))) {
      throw conflict(
        "Some pull requests aren't mapped to this company for their dates. Map the repository or GitHub account to the company first.",
      );
    }
  }

  private async find(workspaceId: string, id: string): Promise<WithEvidence> {
    const a = await this.prisma.achievement.findFirst({
      where: { id, workspaceId },
      include,
    });
    if (!a) throw notFound('Achievement not found.');
    return a;
  }
}
