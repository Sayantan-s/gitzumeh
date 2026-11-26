import { Module } from '@nestjs/common';
import { GitHubAccountsController } from './github-accounts.controller.js';
import { GitHubAccountsService } from './github-accounts.service.js';
import { GitHubConnectController } from './github-connect.controller.js';
import { GitHubCoreModule } from './github-core.module.js';

@Module({
  imports: [GitHubCoreModule],
  controllers: [GitHubConnectController, GitHubAccountsController],
  providers: [GitHubAccountsService],
})
export class GitHubModule {}
