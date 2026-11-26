import { createHash, randomBytes } from 'node:crypto';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { AuditAction, AuditService } from '../audit/audit.service.js';
import type { AuthSession, AuthUser } from '../auth/auth.types.js';
import { workspaceNotFound } from '../common/error-codes.js';
import { AppConfig } from '../config/app-config.service.js';
import { PrismaService } from '../database/prisma.service.js';
import {
  JobName,
  QueueName,
  type DiscoverRepositoriesJob,
} from '../queue/queues.js';
import { GitHubClientFactory } from './github-client.factory.js';
import { GitHubCredentialsService } from './github-credentials.service.js';
import { GitHubOAuthService } from './github-oauth.service.js';
import type { CallbackQuery, ConnectQuery } from './github.schemas.js';

const STATE_TTL_MS = 10 * 60_000;
const hash = (s: string) => createHash('sha256').update(s).digest('hex');

export type CallbackOutcome =
  | { ok: true; accountId: string; reconnected: boolean }
  | { ok: false; error: string; accountId?: string };

/**
 * github-integration.md §4. The OAuth state is random, single-use, short-lived, and
 * bound to the initiating user, session and workspace. The callback trusts only the
 * stored state, never client-supplied workspace or user ids.
 */
@Injectable()
export class GitHubConnectService {
  private readonly logger = new Logger(GitHubConnectService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly oauth: GitHubOAuthService,
    private readonly clients: GitHubClientFactory,
    private readonly credentials: GitHubCredentialsService,
    private readonly audit: AuditService,
    private readonly config: AppConfig,
    @InjectQueue(QueueName.GITHUB_DISCOVERY)
    private readonly discovery: Queue<DiscoverRepositoriesJob>,
  ) {}

  async start(
    user: AuthUser,
    session: AuthSession,
    query: ConnectQuery,
  ): Promise<string> {
    const membership = await this.prisma.membership.findFirst({
      where: {
        workspaceId: query.workspaceId,
        userId: user.id,
        status: 'ACTIVE',
        workspace: { archivedAt: null },
      },
    });
    if (!membership) throw workspaceNotFound();
    if (query.accountId) {
      const account = await this.prisma.gitHubAccount.findFirst({
        where: { id: query.accountId, workspaceId: query.workspaceId },
      });
      if (!account) throw workspaceNotFound();
    }
    const state = randomBytes(32).toString('base64url');
    await this.prisma.oAuthState.create({
      data: {
        stateHash: hash(state),
        userId: user.id,
        workspaceId: query.workspaceId,
        sessionId: session.id,
        flow: query.accountId ? 'reconnect' : 'connect',
        accountId: query.accountId ?? null,
        expiresAt: new Date(Date.now() + STATE_TTL_MS),
      },
    });
    return this.oauth.authorizationUrl(state);
  }

  async complete(
    user: AuthUser | null | undefined,
    session: AuthSession | null | undefined,
    query: CallbackQuery,
    requestId?: string,
  ): Promise<CallbackOutcome> {
    if (query.error) return { ok: false, error: 'authorization_denied' };
    if (!query.code || !query.state)
      return { ok: false, error: 'invalid_callback' };

    // Single use: consume atomically, then validate.
    const stateHash = hash(query.state);
    const consumed = await this.prisma.oAuthState.updateMany({
      where: { stateHash, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    const state = await this.prisma.oAuthState.findUnique({
      where: { stateHash },
    });
    if (consumed.count !== 1 || !state)
      return { ok: false, error: 'invalid_state' };
    if (state.expiresAt < new Date())
      return { ok: false, error: 'state_expired' };
    if (
      !user ||
      !session ||
      state.userId !== user.id ||
      state.sessionId !== session.id
    )
      return { ok: false, error: 'session_mismatch' };

    const stillMember = await this.prisma.membership.findFirst({
      where: {
        workspaceId: state.workspaceId,
        userId: user.id,
        status: 'ACTIVE',
      },
    });
    if (!stillMember) return { ok: false, error: 'workspace_unavailable' };

    let tokens;
    try {
      tokens = await this.oauth.exchange(query.code);
    } catch (error) {
      this.logger.warn('GitHub code exchange failed', {
        status: (error as { status?: number }).status,
      });
      return { ok: false, error: 'exchange_failed' };
    }

    const octokit = this.clients.forToken(tokens.token);
    const { data: ghUser } = await octokit.rest.users.getAuthenticated();
    const githubUserId = BigInt(ghUser.id);
    const encrypted = this.credentials.encryptTokens(tokens);
    const profile = {
      login: ghUser.login,
      name: ghUser.name ?? null,
      avatarUrl: ghUser.avatar_url ?? null,
    };

    const existing = await this.prisma.gitHubAccount.findUnique({
      where: {
        workspaceId_githubUserId: {
          workspaceId: state.workspaceId,
          githubUserId,
        },
      },
    });

    if (existing && state.flow !== 'reconnect') {
      // Explicit reconnect path instead of a silent duplicate (§4 step 10).
      await this.oauth.revoke(tokens.token).catch(() => undefined);
      return { ok: false, error: 'already_connected', accountId: existing.id };
    }
    if (
      state.flow === 'reconnect' &&
      (!existing || existing.id !== state.accountId)
    ) {
      await this.oauth.revoke(tokens.token).catch(() => undefined);
      return { ok: false, error: 'identity_mismatch' };
    }

    const account = existing
      ? await this.prisma.gitHubAccount.update({
          where: { id: existing.id },
          data: {
            ...profile,
            ...encrypted,
            status: 'ACTIVE',
            disconnectedAt: null,
            lastValidatedAt: new Date(),
            connectedByUserId: user.id,
          },
        })
      : await this.prisma.gitHubAccount.create({
          data: {
            workspaceId: state.workspaceId,
            connectedByUserId: user.id,
            githubUserId,
            ...profile,
            ...encrypted,
            lastValidatedAt: new Date(),
          },
        });

    await this.audit.record({
      workspaceId: state.workspaceId,
      actorUserId: user.id,
      action: existing
        ? AuditAction.GITHUB_REAUTHORIZED
        : AuditAction.GITHUB_CONNECTED,
      entityType: 'github_account',
      entityId: account.id,
      metadata: { login: ghUser.login },
      requestId,
    });
    await this.enqueueDiscovery(
      state.workspaceId,
      account.id,
      user.id,
      requestId,
    );
    return { ok: true, accountId: account.id, reconnected: Boolean(existing) };
  }

  async enqueueDiscovery(
    workspaceId: string,
    githubAccountId: string,
    userId?: string | null,
    requestId?: string | null,
  ) {
    await this.discovery.add(
      JobName.DISCOVER_REPOSITORIES,
      {
        v: 1,
        workspaceId,
        githubAccountId,
        requestedByUserId: userId ?? null,
        requestId: requestId ?? null,
      },
      // Stable id: concurrent requests for the same account collapse into one job.
      {
        jobId: `discover.${githubAccountId}.${Math.floor(Date.now() / 60_000)}`,
      },
    );
  }

  redirectUrl(outcome: CallbackOutcome) {
    const url = new URL(this.config.github.connectRedirectUrl);
    if (outcome.ok) {
      url.searchParams.set(
        'status',
        outcome.reconnected ? 'reconnected' : 'connected',
      );
      url.searchParams.set('accountId', outcome.accountId);
    } else {
      url.searchParams.set('status', 'error');
      url.searchParams.set('error', outcome.error);
      if (outcome.accountId)
        url.searchParams.set('accountId', outcome.accountId);
    }
    return url.toString();
  }
}
