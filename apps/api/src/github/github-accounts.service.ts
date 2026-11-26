import { Injectable, Logger } from '@nestjs/common';
import { AuditAction, AuditService } from '../audit/audit.service.js';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import {
  AppException,
  ErrorCode,
  invalidState,
  notFound,
} from '../common/error-codes.js';
import { idCursorArgs, toPage, type Pagination } from '../common/pagination.js';
import { PrismaService } from '../database/prisma.service.js';
import { toRepositoryResponse } from '../repositories/repository.mapper.js';
import { HttpStatus } from '@nestjs/common';
import { GitHubClientFactory } from './github-client.factory.js';
import { GitHubConnectService } from './github-connect.service.js';
import { GitHubCredentialsService } from './github-credentials.service.js';
import { GitHubError } from './github-errors.js';
import { GitHubOAuthService } from './github-oauth.service.js';
import { toGitHubAccountResponse } from './github-account.mapper.js';
import { RateLimitCoordinator } from './rate-limit.coordinator.js';

@Injectable()
export class GitHubAccountsService {
  private readonly logger = new Logger(GitHubAccountsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clients: GitHubClientFactory,
    private readonly credentials: GitHubCredentialsService,
    private readonly oauth: GitHubOAuthService,
    private readonly connect: GitHubConnectService,
    private readonly rateLimits: RateLimitCoordinator,
    private readonly audit: AuditService,
  ) {}

  async list(m: WorkspaceMembership) {
    const accounts = await this.prisma.gitHubAccount.findMany({
      where: { workspaceId: m.workspaceId },
      orderBy: { connectedAt: 'asc' },
    });
    return {
      accounts: accounts.map(toGitHubAccountResponse),
      installUrl: this.oauth.installUrl(),
    };
  }

  async get(m: WorkspaceMembership, accountId: string) {
    const account = await this.find(m.workspaceId, accountId);
    const [repositoryCount, lastSync] = await Promise.all([
      this.prisma.repositoryAccess.count({
        where: {
          workspaceId: m.workspaceId,
          githubAccountId: accountId,
          revokedAt: null,
        },
      }),
      this.prisma.syncJob.findFirst({
        where: { workspaceId: m.workspaceId, githubAccountId: accountId },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return {
      ...toGitHubAccountResponse(account),
      repositoryCount,
      lastSync: lastSync
        ? {
            id: lastSync.id,
            status: lastSync.status,
            createdAt: lastSync.createdAt,
            completedAt: lastSync.completedAt,
          }
        : null,
      rateLimit: await this.rateLimits.state(accountId),
      installUrl: this.oauth.installUrl(),
    };
  }

  /** Confirms the credential still works (refreshing it if needed) and updates the profile. */
  async validate(m: WorkspaceMembership, accountId: string) {
    const account = await this.find(m.workspaceId, accountId);
    if (account.status === 'DISCONNECTED')
      throw invalidState('This GitHub account is disconnected.');
    try {
      const octokit = await this.clients.forAccount(m.workspaceId, accountId);
      const { data } = await octokit.rest.users.getAuthenticated();
      if (BigInt(data.id) !== account.githubUserId)
        throw new GitHubError(
          'AUTH',
          'Token belongs to a different GitHub user',
        );
      const updated = await this.prisma.gitHubAccount.update({
        where: { id: accountId },
        data: {
          login: data.login,
          name: data.name ?? null,
          avatarUrl: data.avatar_url,
          lastValidatedAt: new Date(),
        },
      });
      return {
        valid: true,
        account: toGitHubAccountResponse(updated),
        rateLimit: await this.rateLimits.state(accountId),
      };
    } catch (error) {
      if (error instanceof GitHubError && error.kind === 'AUTH') {
        const refreshed = await this.find(m.workspaceId, accountId);
        return {
          valid: false,
          reason: ErrorCode.GITHUB_REAUTH_REQUIRED,
          account: toGitHubAccountResponse(refreshed),
        };
      }
      if (error instanceof GitHubError && error.kind === 'RATE_LIMITED') {
        throw new AppException(
          ErrorCode.GITHUB_RATE_LIMITED,
          'GitHub rate limit reached for this account.',
          HttpStatus.TOO_MANY_REQUESTS,
          {
            retryAt: error.retryAt?.toISOString(),
          },
        );
      }
      throw error;
    }
  }

  /**
   * github-integration.md §12: revoke at GitHub, wipe stored credentials, stop sync
   * work, and audit. Imported metadata is kept (and still visible) per the default
   * retention policy; the privacy deletion workflow removes it on request.
   */
  async disconnect(
    user: AuthUser,
    m: WorkspaceMembership,
    accountId: string,
    requestId?: string,
  ) {
    const account = await this.find(m.workspaceId, accountId);
    if (account.status === 'DISCONNECTED') return;
    const token = await this.credentials.storedAccessToken(
      m.workspaceId,
      accountId,
    );
    if (token) {
      await this.oauth
        .revoke(token)
        .catch((e) =>
          this.logger.warn('GitHub token revocation failed', {
            githubAccountId: accountId,
            status: (e as { status?: number }).status,
          }),
        );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.gitHubAccount.update({
        where: { id: accountId },
        data: {
          status: 'DISCONNECTED',
          disconnectedAt: new Date(),
          encryptedAccessToken: null,
          encryptedRefreshToken: null,
          encryptionKeyVersion: null,
          tokenExpiresAt: null,
          refreshTokenExpiresAt: null,
        },
      });
      await tx.repositoryAccess.updateMany({
        where: {
          workspaceId: m.workspaceId,
          githubAccountId: accountId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
      // Workers check cancelRequestedAt and account status before every external call.
      await tx.syncJob.updateMany({
        where: {
          workspaceId: m.workspaceId,
          githubAccountId: accountId,
          status: { in: ['QUEUED', 'RUNNING'] },
        },
        data: { cancelRequestedAt: new Date() },
      });
      await this.audit.record(
        {
          workspaceId: m.workspaceId,
          actorUserId: user.id,
          action: AuditAction.GITHUB_DISCONNECTED,
          entityType: 'github_account',
          entityId: accountId,
          metadata: { login: account.login },
          requestId,
        },
        tx,
      );
    });
  }

  async repositories(
    m: WorkspaceMembership,
    accountId: string,
    page: Pagination,
  ) {
    await this.find(m.workspaceId, accountId);
    const rows = await this.prisma.repository.findMany({
      where: {
        workspaceId: m.workspaceId,
        archivedAt: null,
        access: { some: { githubAccountId: accountId, revokedAt: null } },
      },
      orderBy: { id: 'asc' },
      ...idCursorArgs(page),
    });
    return toPage(rows, page.limit).map(toRepositoryResponse);
  }

  async refreshRepositories(
    user: AuthUser,
    m: WorkspaceMembership,
    accountId: string,
    requestId?: string,
  ) {
    const account = await this.find(m.workspaceId, accountId);
    if (account.status !== 'ACTIVE')
      throw new AppException(
        ErrorCode.GITHUB_REAUTH_REQUIRED,
        'Reconnect this GitHub account first.',
        HttpStatus.CONFLICT,
      );
    await this.connect.enqueueDiscovery(
      m.workspaceId,
      accountId,
      user.id,
      requestId,
    );
    return { status: 'QUEUED' };
  }

  private async find(workspaceId: string, accountId: string) {
    const account = await this.prisma.gitHubAccount.findFirst({
      where: { id: accountId, workspaceId },
    });
    if (!account) throw notFound('GitHub account not found.');
    return account;
  }
}
