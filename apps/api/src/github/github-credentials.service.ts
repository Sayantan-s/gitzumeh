import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { AuditAction, AuditService } from '../audit/audit.service.js';
import { TokenCipher } from '../crypto/token-cipher.js';
import { PrismaService } from '../database/prisma.service.js';
import { REDIS } from '../redis/redis.module.js';
import { GitHubError } from './github-errors.js';
import { GitHubOAuthService, type UserTokens } from './github-oauth.service.js';

const REFRESH_SKEW_MS = 5 * 60_000;

/**
 * Loads and decrypts a GitHub user token just in time, refreshing it when it's about
 * to expire. Refresh tokens are single-use, so refreshes are serialized per account
 * with a Redis lock. Tokens never leave this service except to build a client.
 */
@Injectable()
export class GitHubCredentialsService {
  private readonly logger = new Logger(GitHubCredentialsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: TokenCipher,
    private readonly oauth: GitHubOAuthService,
    private readonly audit: AuditService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  encryptTokens(tokens: UserTokens) {
    const access = this.cipher.encrypt(tokens.token);
    const refresh = tokens.refreshToken
      ? this.cipher.encrypt(tokens.refreshToken)
      : null;
    return {
      encryptedAccessToken: access.ciphertext,
      encryptedRefreshToken: refresh?.ciphertext ?? null,
      encryptionKeyVersion: access.keyVersion,
      tokenExpiresAt: tokens.expiresAt,
      refreshTokenExpiresAt: tokens.refreshTokenExpiresAt,
    };
  }

  /** A usable access token for an ACTIVE account, or a GitHubError('AUTH'). */
  async accessToken(
    workspaceId: string,
    githubAccountId: string,
  ): Promise<string> {
    const account = await this.load(workspaceId, githubAccountId);
    if (!this.expiresSoon(account.tokenExpiresAt))
      return this.decrypt(
        account.encryptedAccessToken!,
        account.encryptionKeyVersion!,
      );
    return this.refreshLocked(workspaceId, githubAccountId);
  }

  private async load(workspaceId: string, githubAccountId: string) {
    const account = await this.prisma.gitHubAccount.findFirst({
      where: { id: githubAccountId, workspaceId },
    });
    if (
      !account ||
      account.status !== 'ACTIVE' ||
      !account.encryptedAccessToken ||
      !account.encryptionKeyVersion
    ) {
      throw new GitHubError('AUTH', 'GitHub account is not active');
    }
    return account;
  }

  private expiresSoon(expiresAt: Date | null) {
    return (
      expiresAt !== null && expiresAt.getTime() - Date.now() < REFRESH_SKEW_MS
    );
  }

  private decrypt(ciphertext: Uint8Array, version: string) {
    return this.cipher.decrypt(ciphertext, version);
  }

  private async refreshLocked(
    workspaceId: string,
    githubAccountId: string,
  ): Promise<string> {
    const lockKey = `devtrack:gh:refresh:${githubAccountId}`;
    const owner = `${process.pid}:${Math.random()}`;
    for (let attempt = 0; attempt < 50; attempt++) {
      const got = await this.redis.set(lockKey, owner, 'PX', 30_000, 'NX');
      if (got) {
        try {
          // Another holder may have refreshed while we waited.
          const account = await this.load(workspaceId, githubAccountId);
          if (!this.expiresSoon(account.tokenExpiresAt))
            return this.decrypt(
              account.encryptedAccessToken!,
              account.encryptionKeyVersion!,
            );
          if (
            !account.encryptedRefreshToken ||
            (account.refreshTokenExpiresAt &&
              account.refreshTokenExpiresAt < new Date())
          ) {
            await this.markReauthRequired(
              workspaceId,
              githubAccountId,
              'refresh_token_missing_or_expired',
            );
            throw new GitHubError('AUTH', 'GitHub authorization expired');
          }
          let tokens: UserTokens;
          try {
            tokens = await this.oauth.refresh(
              this.decrypt(
                account.encryptedRefreshToken,
                account.encryptionKeyVersion!,
              ),
            );
          } catch (error) {
            const status = (error as { status?: number }).status;
            if (status === undefined || status >= 500)
              throw new GitHubError(
                'TRANSIENT',
                'GitHub token refresh failed',
                status,
              );
            await this.markReauthRequired(
              workspaceId,
              githubAccountId,
              'refresh_rejected',
            );
            throw new GitHubError(
              'AUTH',
              'GitHub refused to refresh the authorization',
              status,
            );
          }
          await this.prisma.gitHubAccount.update({
            where: { id: githubAccountId },
            data: {
              ...this.encryptTokens(tokens),
              lastValidatedAt: new Date(),
            },
          });
          return tokens.token;
        } finally {
          await this.redis.eval(
            `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0`,
            1,
            lockKey,
            owner,
          );
        }
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new GitHubError(
      'TRANSIENT',
      'Timed out waiting for GitHub token refresh',
    );
  }

  /** Called when GitHub rejects a credential: stop work and ask the user to reconnect. */
  async markReauthRequired(
    workspaceId: string,
    githubAccountId: string,
    reason: string,
  ) {
    const updated = await this.prisma.gitHubAccount.updateMany({
      where: { id: githubAccountId, workspaceId, status: 'ACTIVE' },
      data: { status: 'REAUTH_REQUIRED' },
    });
    if (updated.count === 1) {
      this.logger.warn('GitHub account requires reauthorization', {
        githubAccountId,
        reason,
      });
      await this.audit.record({
        workspaceId,
        action: AuditAction.GITHUB_REAUTH_REQUIRED,
        entityType: 'github_account',
        entityId: githubAccountId,
        metadata: { reason },
      });
    }
  }

  /** Decrypts the stored access token for revocation during disconnect. */
  async storedAccessToken(
    workspaceId: string,
    githubAccountId: string,
  ): Promise<string | null> {
    const account = await this.prisma.gitHubAccount.findFirst({
      where: { id: githubAccountId, workspaceId },
    });
    if (!account?.encryptedAccessToken || !account.encryptionKeyVersion)
      return null;
    try {
      return this.decrypt(
        account.encryptedAccessToken,
        account.encryptionKeyVersion,
      );
    } catch {
      return null;
    }
  }
}
