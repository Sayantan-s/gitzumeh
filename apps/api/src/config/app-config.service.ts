import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from './env.schema.js';

/** Typed access to the validated environment. */
@Injectable()
export class AppConfig {
  constructor(private readonly config: ConfigService<Env, true>) {}

  get<K extends keyof Env>(key: K): Env[K] {
    return this.config.get(key, { infer: true });
  }

  get isProduction() {
    return this.get('NODE_ENV') === 'production';
  }

  get github() {
    const appId = this.get('GITHUB_APP_ID');
    const clientId = this.get('GITHUB_APP_CLIENT_ID');
    const clientSecret = this.get('GITHUB_APP_CLIENT_SECRET');
    const privateKey = this.get('GITHUB_APP_PRIVATE_KEY')?.replace(
      /\\n/g,
      '\n',
    );
    const webhookSecret = this.get('GITHUB_WEBHOOK_SECRET');
    return {
      configured: Boolean(appId && clientId && clientSecret),
      appId,
      slug: this.get('GITHUB_APP_SLUG'),
      clientId,
      clientSecret,
      privateKey,
      webhookSecret,
      connectRedirectUrl: this.get('GITHUB_CONNECT_REDIRECT_URL'),
      callbackUrl: `${this.get('BETTER_AUTH_URL')}/api/v1/github/callback`,
    };
  }
}
