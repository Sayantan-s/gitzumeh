import { Injectable } from '@nestjs/common';
import {
  deleteToken,
  exchangeWebFlowCode,
  getWebFlowAuthorizationUrl,
  refreshToken,
} from '@octokit/oauth-methods';
import { dependencyUnavailable } from '../common/error-codes.js';
import { AppConfig } from '../config/app-config.service.js';

export interface UserTokens {
  token: string;
  expiresAt: Date | null;
  refreshToken: string | null;
  refreshTokenExpiresAt: Date | null;
}

/** GitHub App user-to-server authorization (web flow), with expiring, refreshable tokens. */
@Injectable()
export class GitHubOAuthService {
  constructor(private readonly config: AppConfig) {}

  private credentials() {
    const gh = this.config.github;
    if (!gh.configured || !gh.clientId || !gh.clientSecret) {
      throw dependencyUnavailable(
        'GitHub integration is not configured on this server.',
      );
    }
    return { clientId: gh.clientId, clientSecret: gh.clientSecret };
  }

  authorizationUrl(state: string) {
    const { clientId } = this.credentials();
    return getWebFlowAuthorizationUrl({
      clientType: 'github-app',
      clientId,
      state,
      redirectUrl: this.config.github.callbackUrl,
    }).url;
  }

  installUrl() {
    const slug = this.config.github.slug;
    return slug ? `https://github.com/apps/${slug}/installations/new` : null;
  }

  async exchange(code: string): Promise<UserTokens> {
    const { clientId, clientSecret } = this.credentials();
    const { authentication } = await exchangeWebFlowCode({
      clientType: 'github-app',
      clientId,
      clientSecret,
      code,
      redirectUrl: this.config.github.callbackUrl,
    });
    return toTokens(authentication);
  }

  async refresh(refresh: string): Promise<UserTokens> {
    const { clientId, clientSecret } = this.credentials();
    const { authentication } = await refreshToken({
      clientType: 'github-app',
      clientId,
      clientSecret,
      refreshToken: refresh,
    });
    return toTokens(authentication);
  }

  /** Revokes the token at GitHub. Best-effort: a token GitHub already forgot is fine. */
  async revoke(token: string) {
    const { clientId, clientSecret } = this.credentials();
    await deleteToken({
      clientType: 'github-app',
      clientId,
      clientSecret,
      token,
    }).catch((e: { status?: number }) => {
      if (e.status !== 404 && e.status !== 422) throw e;
    });
  }
}

function toTokens(auth: {
  token: string;
  expiresAt?: string;
  refreshToken?: string;
  refreshTokenExpiresAt?: string;
}): UserTokens {
  return {
    token: auth.token,
    expiresAt: auth.expiresAt ? new Date(auth.expiresAt) : null,
    refreshToken: auth.refreshToken ?? null,
    refreshTokenExpiresAt: auth.refreshTokenExpiresAt
      ? new Date(auth.refreshTokenExpiresAt)
      : null,
  };
}
