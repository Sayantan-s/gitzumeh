import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';

/**
 * Which employer a set of PRs belongs to: the single company whose repository
 * mapping (or, failing that, identity mapping) covers every PR at its merge date.
 */
@Injectable()
export class AchievementCompanyResolver {
  constructor(private readonly prisma: PrismaService) {}

  async companiesFor(
    workspaceId: string,
    pullRequestIds: string[],
  ): Promise<Map<string, Set<string>>> {
    const prs = await this.prisma.pullRequest.findMany({
      where: { workspaceId, id: { in: pullRequestIds } },
      select: {
        id: true,
        repositoryId: true,
        authorGithubUserId: true,
        mergedAtGithub: true,
        createdAtGithub: true,
      },
    });
    const repoMaps = await this.prisma.companyRepository.findMany({
      where: {
        workspaceId,
        repositoryId: { in: prs.map((p) => p.repositoryId) },
        company: { archivedAt: null },
      },
    });
    const accountMaps = await this.prisma.companyGitHubAccount.findMany({
      where: { workspaceId, company: { archivedAt: null } },
      include: { githubAccount: { select: { githubUserId: true } } },
    });
    const within = (at: Date, from: Date | null, to: Date | null) =>
      (!from || at >= from) &&
      (!to || at.getTime() < to.getTime() + 86_400_000);
    const result = new Map<string, Set<string>>();
    for (const p of prs) {
      const at = p.mergedAtGithub ?? p.createdAtGithub;
      const set = new Set<string>();
      for (const m of repoMaps)
        if (
          m.repositoryId === p.repositoryId &&
          within(at, m.validFrom, m.validTo)
        )
          set.add(m.companyId);
      if (set.size === 0 && p.authorGithubUserId !== null) {
        for (const m of accountMaps)
          if (
            m.githubAccount.githubUserId === p.authorGithubUserId &&
            within(at, m.validFrom, m.validTo)
          )
            set.add(m.companyId);
      }
      result.set(p.id, set);
    }
    return result;
  }

  async resolve(
    workspaceId: string,
    pullRequestIds: string[],
  ): Promise<string | null> {
    const map = await this.companiesFor(workspaceId, pullRequestIds);
    const sets = [...map.values()];
    if (sets.length === 0) return null;
    const common = [...sets[0]].filter((c) => sets.every((s) => s.has(c)));
    return common.length === 1 ? common[0] : null;
  }

  /** True if every PR can belong to `companyId`. */
  async allowed(
    workspaceId: string,
    companyId: string,
    pullRequestIds: string[],
  ) {
    const map = await this.companiesFor(workspaceId, pullRequestIds);
    return [...map.values()].every((set) => set.has(companyId));
  }
}
