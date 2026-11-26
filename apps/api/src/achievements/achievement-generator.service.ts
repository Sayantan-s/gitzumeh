import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { AI_PROVIDER, type AiProvider } from '../ai/ai-provider.js';
import { ConsentCoreService } from '../consent/consent-core.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { UsageService } from '../usage/usage.service.js';
import {
  ACHIEVEMENT_PROMPT_VERSION,
  ACHIEVEMENT_SYSTEM,
  ACHIEVEMENT_TASK,
  AchievementTextSchema,
  deterministicText,
  type AchievementText,
  type AnalysisDigest,
} from './achievement-writer.js';
import {
  groupPullRequests,
  GROUPING_VERSION,
  type GroupablePr,
} from './grouping.js';
import { AchievementCompanyResolver } from './company-resolver.service.js';

const MAX_PRS = 2000;

/**
 * Regenerates SUGGESTED achievements for a workspace. PRs already in approved,
 * rejected-by-user, edited or user-created achievements are left alone, and a
 * grouping the user rejected is never suggested again.
 */
@Injectable()
export class AchievementGenerator {
  private readonly logger = new Logger(AchievementGenerator.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly consent: ConsentCoreService,
    private readonly companies: AchievementCompanyResolver,
    private readonly usage: UsageService,
    @Inject(AI_PROVIDER) private readonly ai: AiProvider,
  ) {}

  async refresh(workspaceId: string) {
    const workspace = await this.prisma.workspace.findFirst({
      where: { id: workspaceId, archivedAt: null },
    });
    if (!workspace) return { skipped: true };

    // PRs claimed by decisions the user made stay out of automatic regrouping.
    const locked = await this.prisma.achievementEvidence.findMany({
      where: {
        workspaceId,
        achievement: {
          OR: [
            { status: 'APPROVED' },
            { userEdited: true },
            { source: 'USER' },
          ],
        },
      },
      select: { pullRequestId: true },
    });
    const lockedIds = new Set(locked.map((l) => l.pullRequestId));
    const rejectedKeys = new Set(
      (
        await this.prisma.achievement.findMany({
          where: {
            workspaceId,
            status: 'REJECTED',
            groupingKey: { not: null },
          },
          select: { groupingKey: true },
        })
      ).map((a) => a.groupingKey!),
    );

    const analyses = await this.prisma.codeAnalysis.findMany({
      where: {
        workspaceId,
        status: 'COMPLETED',
        pullRequest: { isMerged: true },
      },
      orderBy: [{ pullRequestId: 'asc' }, { analysisVersion: 'desc' }],
      distinct: ['pullRequestId'],
      take: MAX_PRS,
      include: {
        pullRequest: {
          include: {
            repository: { select: { fullName: true } },
            files: { select: { filename: true } },
            commits: { select: { authorGithubUserId: true } },
          },
        },
      },
    });
    const candidates = analyses.filter((a) => !lockedIds.has(a.pullRequestId));
    const groupable: GroupablePr[] = candidates.map((a) => ({
      id: a.pullRequestId,
      repositoryId: a.pullRequest.repositoryId,
      title: a.pullRequest.title,
      body: a.pullRequest.body,
      mergedAt: a.pullRequest.mergedAtGithub,
      files: a.pullRequest.files.map((f) => f.filename),
      technologies: a.technologies,
      category: a.category,
      confidence: a.confidence,
    }));
    const byPr = new Map(candidates.map((a) => [a.pullRequestId, a]));
    const groups = groupPullRequests(groupable)
      .map((g) => ({ ...g, key: keyOf(g.prIds) }))
      .filter((g) => !rejectedKeys.has(g.key));

    const existing = await this.prisma.achievement.findMany({
      where: {
        workspaceId,
        status: 'SUGGESTED',
        source: 'SYSTEM',
        userEdited: false,
      },
      select: { id: true, groupingKey: true },
    });
    const keep = new Set(groups.map((g) => g.key));
    const stale = existing.filter(
      (e) => !e.groupingKey || !keep.has(e.groupingKey),
    );
    if (stale.length)
      await this.prisma.achievement.deleteMany({
        where: { id: { in: stale.map((s) => s.id) } },
      });
    const existingKeys = new Set(existing.map((e) => e.groupingKey));

    let created = 0;
    for (const g of groups) {
      if (existingKeys.has(g.key)) continue;
      const items = g.prIds.map((id) => byPr.get(id)!);
      const digests: AnalysisDigest[] = items.map((a) => ({
        number: a.pullRequest.number,
        repository: a.pullRequest.repository.fullName,
        title: a.pullRequest.title,
        summary: a.summary,
        problem: a.problem,
        technologies: a.technologies,
        category: a.category,
        resumeBullet: a.resumeBullet,
        impactDescription: a.impactDescription,
        soleAuthor: a.pullRequest.commits.every(
          (c) => c.authorGithubUserId === a.pullRequest.authorGithubUserId,
        ),
      }));
      const { text, model } = await this.write(
        workspaceId,
        items.map((a) => a.consentId),
        digests,
      );
      const technologies = [
        ...new Set(items.flatMap((a) => a.technologies)),
      ].slice(0, 15);
      const categories = items
        .map((a) => a.category)
        .filter(Boolean) as string[];
      const category = mode(categories);
      const companyId = await this.companies.resolve(workspaceId, g.prIds);
      await this.prisma.achievement.create({
        data: {
          workspaceId,
          companyId,
          title: text.title,
          description: text.description,
          resumeBullet: text.resumeBullet,
          category,
          technologies,
          confidence: g.confidence,
          groupingKey: g.key,
          status: 'SUGGESTED',
          source: 'SYSTEM',
          createdBy: GROUPING_VERSION,
          model,
          promptVersion: model ? ACHIEVEMENT_PROMPT_VERSION : null,
          evidence: {
            create: g.prIds.map((pullRequestId) => ({
              workspaceId,
              pullRequestId,
            })),
          },
        },
      });
      created++;
    }
    this.logger.log('Achievements refreshed', {
      workspaceId,
      candidates: groups.length,
      created,
      removed: stale.length,
    });
    return { created, removed: stale.length, groups: groups.length };
  }

  /**
   * Polishes text with the model only when every analysis in the group was made
   * under a consent that is still active; otherwise uses deterministic text.
   */
  private async write(
    workspaceId: string,
    consentIds: (string | null)[],
    digests: AnalysisDigest[],
  ): Promise<{ text: AchievementText; model: string | null }> {
    const fallback = { text: deterministicText(digests), model: null };
    if (!this.ai.configured || consentIds.some((c) => !c)) return fallback;
    for (const id of new Set(consentIds))
      if (!(await this.consent.stillActive(workspaceId, id!))) return fallback;
    if (!(await this.usage.withinLimit(workspaceId))) return fallback;
    try {
      const r = await this.ai.generateStructured({
        system: ACHIEVEMENT_SYSTEM,
        task: ACHIEVEMENT_TASK,
        sections: [{ label: 'ANALYSES', content: JSON.stringify(digests) }],
        schema: AchievementTextSchema,
        maxOutputTokens: 1500,
      });
      await this.usage.record({
        workspaceId,
        kind: 'ACHIEVEMENT',
        provider: r.provider,
        model: r.model,
        ...r.usage,
        estimatedCostUsd: this.ai.estimateCostUsd(r.usage),
      });
      return { text: r.data, model: r.model };
    } catch (error) {
      this.logger.warn(
        'Achievement text generation failed; using deterministic text',
        { workspaceId, error: (error as Error).name },
      );
      return fallback;
    }
  }
}

const keyOf = (ids: string[]) =>
  createHash('sha256')
    .update([...ids].sort().join(','))
    .digest('hex')
    .slice(0, 40);

function mode(values: string[]): string | null {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return (
    [...counts.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    )[0]?.[0] ?? null
  );
}
