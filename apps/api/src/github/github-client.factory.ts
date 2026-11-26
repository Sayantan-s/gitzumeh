import { Injectable, Logger } from '@nestjs/common';
import { Octokit } from 'octokit';
import { GitHubCredentialsService } from './github-credentials.service.js';
import { classifyGitHubError, GitHubError } from './github-errors.js';
import { RateLimitCoordinator } from './rate-limit.coordinator.js';

export type GitHubClient = Octokit;

/**
 * Builds a read-only Octokit for one connected account. Every response feeds the
 * shared rate-limit state; a limit pauses the credential for all workers; a 401
 * marks the account REAUTH_REQUIRED. Callers get classified GitHubErrors.
 */
@Injectable()
export class GitHubClientFactory {
  private readonly logger = new Logger(GitHubClientFactory.name);

  constructor(
    private readonly credentials: GitHubCredentialsService,
    private readonly rateLimits: RateLimitCoordinator,
  ) {}

  async forAccount(
    workspaceId: string,
    githubAccountId: string,
  ): Promise<GitHubClient> {
    await this.rateLimits.assertAvailable(githubAccountId);
    const token = await this.credentials.accessToken(
      workspaceId,
      githubAccountId,
    );
    return this.build(token, workspaceId, githubAccountId);
  }

  /** A client for a token not yet stored (the OAuth callback). */
  forToken(token: string): GitHubClient {
    return this.build(token);
  }

  private build(
    token: string,
    workspaceId?: string,
    githubAccountId?: string,
  ): GitHubClient {
    const octokit = new Octokit({
      auth: token,
      userAgent: 'DevTrack/1.0',
      request: { timeout: 30_000 },
      throttle: {
        // Short waits are retried once in-process; longer ones pause the credential.
        onRateLimit: (
          retryAfter: number,
          _options: unknown,
          _o: unknown,
          retryCount: number,
        ) => retryCount < 1 && retryAfter <= 10,
        onSecondaryRateLimit: (
          retryAfter: number,
          _options: unknown,
          _o: unknown,
          retryCount: number,
        ) => retryCount < 1 && retryAfter <= 10,
      },
      retry: { doNotRetry: [400, 401, 403, 404, 410, 422, 451] },
    });

    if (githubAccountId && workspaceId) {
      octokit.hook.after('request', async (response) => {
        await this.rateLimits
          .record(
            githubAccountId,
            response.headers as Record<string, string | number | undefined>,
          )
          .catch(() => undefined);
      });
      octokit.hook.error('request', async (error) => {
        const classified = classifyGitHubError(error);
        const headers = (
          error as {
            response?: {
              headers?: Record<string, string | number | undefined>;
            };
          }
        ).response?.headers;
        if (headers)
          await this.rateLimits
            .record(githubAccountId, headers)
            .catch(() => undefined);
        if (classified.kind === 'RATE_LIMITED' && classified.retryAt) {
          await this.rateLimits.pause(
            githubAccountId,
            classified.retryAt,
            classified.message,
          );
        }
        if (classified.kind === 'AUTH') {
          await this.credentials.markReauthRequired(
            workspaceId,
            githubAccountId,
            'github_401',
          );
        }
        throw classified;
      });
    } else {
      octokit.hook.error('request', async (error) => {
        throw classifyGitHubError(error);
      });
    }
    return octokit;
  }
}

export { GitHubError };
