import { Module } from '@nestjs/common';
import { GitHubClientFactory } from './github-client.factory.js';
import { GitHubConnectService } from './github-connect.service.js';
import { GitHubCredentialsService } from './github-credentials.service.js';
import { GitHubOAuthService } from './github-oauth.service.js';
import { RateLimitCoordinator } from './rate-limit.coordinator.js';
import { RepositoryDiscoveryService } from './repository-discovery.service.js';

/** GitHub clients and credentials, shared by the API and the worker. No controllers. */
@Module({
  providers: [
    GitHubOAuthService,
    GitHubCredentialsService,
    RateLimitCoordinator,
    GitHubClientFactory,
    GitHubConnectService,
    RepositoryDiscoveryService,
  ],
  exports: [
    GitHubOAuthService,
    GitHubCredentialsService,
    RateLimitCoordinator,
    GitHubClientFactory,
    GitHubConnectService,
    RepositoryDiscoveryService,
  ],
})
export class GitHubCoreModule {}
