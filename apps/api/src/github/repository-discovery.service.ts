import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { GitHubClientFactory } from './github-client.factory.js';

/**
 * Discovers repositories a GitHub App user token can reach: the installations the
 * user can access, then each installation's repositories. One canonical Repository
 * per workspace + GitHub repository id; access paths live in RepositoryAccess.
 */
@Injectable()
export class RepositoryDiscoveryService {
  private readonly logger = new Logger(RepositoryDiscoveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clients: GitHubClientFactory,
  ) {}

  async discover(workspaceId: string, githubAccountId: string) {
    const account = await this.prisma.gitHubAccount.findFirst({
      where: { id: githubAccountId, workspaceId },
    });
    if (!account || account.status !== 'ACTIVE')
      return { skipped: true, repositories: 0 };

    const octokit = await this.clients.forAccount(workspaceId, githubAccountId);
    const startedAt = new Date();
    const installations = await octokit.paginate('GET /user/installations', {
      per_page: 100,
    });
    let count = 0;

    for (const inst of installations) {
      const accountInfo = inst.account as {
        login?: string;
        slug?: string;
        type?: string;
      } | null;
      await this.prisma.gitHubInstallation.upsert({
        where: {
          workspaceId_githubInstallationId: {
            workspaceId,
            githubInstallationId: BigInt(inst.id),
          },
        },
        create: {
          workspaceId,
          githubInstallationId: BigInt(inst.id),
          accountLogin: accountInfo?.login ?? accountInfo?.slug ?? 'unknown',
          accountType: accountInfo?.type ?? 'Organization',
          repositorySelection: inst.repository_selection ?? null,
          suspendedAt: inst.suspended_at ? new Date(inst.suspended_at) : null,
        },
        update: {
          accountLogin: accountInfo?.login ?? accountInfo?.slug ?? 'unknown',
          repositorySelection: inst.repository_selection ?? null,
          suspendedAt: inst.suspended_at ? new Date(inst.suspended_at) : null,
          deletedAt: null,
        },
      });
      if (inst.suspended_at) continue;

      // Page by page so a large installation never holds everything in memory.
      for await (const { data } of octokit.paginate.iterator(
        'GET /user/installations/{installation_id}/repositories',
        { installation_id: inst.id, per_page: 100 },
      )) {
        const repos = (
          Array.isArray(data)
            ? data
            : ((data as { repositories?: unknown[] }).repositories ?? [])
        ) as RepoPayload[];
        for (const repo of repos) {
          await this.upsertRepository(
            workspaceId,
            githubAccountId,
            BigInt(inst.id),
            repo,
          );
          count++;
        }
      }
    }

    // Anything not seen in this pass is no longer reachable through this identity.
    await this.prisma.repositoryAccess.updateMany({
      where: {
        workspaceId,
        githubAccountId,
        revokedAt: null,
        lastSeenAt: { lt: startedAt },
      },
      data: { revokedAt: new Date() },
    });
    this.logger.log('Repository discovery finished', {
      workspaceId,
      githubAccountId,
      repositories: count,
      installations: installations.length,
    });
    return {
      skipped: false,
      repositories: count,
      installations: installations.length,
    };
  }

  private async upsertRepository(
    workspaceId: string,
    githubAccountId: string,
    installationId: bigint,
    repo: RepoPayload,
  ) {
    const metadata = {
      ownerLogin: repo.owner.login,
      name: repo.name,
      fullName: repo.full_name,
      description: repo.description ?? null,
      isPrivate: repo.private,
      isFork: repo.fork ?? false,
      isArchived: repo.archived ?? false,
      defaultBranch: repo.default_branch ?? null,
      htmlUrl: repo.html_url,
      pushedAtGithub: repo.pushed_at
        ? new Date(repo.pushed_at)
        : repo.updated_at
          ? new Date(repo.updated_at)
          : null,
    };
    const repository = await this.prisma.repository.upsert({
      where: {
        workspaceId_githubRepositoryId: {
          workspaceId,
          githubRepositoryId: BigInt(repo.id),
        },
      },
      create: { workspaceId, githubRepositoryId: BigInt(repo.id), ...metadata },
      update: metadata,
    });
    await this.prisma.repositoryAccess.upsert({
      where: {
        repositoryId_githubAccountId: {
          repositoryId: repository.id,
          githubAccountId,
        },
      },
      create: {
        workspaceId,
        repositoryId: repository.id,
        githubAccountId,
        githubInstallationId: installationId,
        permissions: repo.permissions ?? undefined,
      },
      update: {
        lastSeenAt: new Date(),
        revokedAt: null,
        githubInstallationId: installationId,
        permissions: repo.permissions ?? undefined,
      },
    });
  }
}

interface RepoPayload {
  id: number;
  name: string;
  full_name: string;
  owner: { login: string };
  description?: string | null;
  private: boolean;
  fork?: boolean;
  archived?: boolean;
  default_branch?: string;
  html_url: string;
  pushed_at?: string | null;
  updated_at?: string | null;
  permissions?: Record<string, boolean>;
}
