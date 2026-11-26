import { Module } from '@nestjs/common';
import { GitHubCoreModule } from '../github/github-core.module.js';
import { SyncCoreModule } from './sync-core.module.js';
import { SyncController } from './sync.controller.js';
import { SyncService } from './sync.service.js';

@Module({
  imports: [GitHubCoreModule, SyncCoreModule],
  controllers: [SyncController],
  providers: [SyncService],
})
export class SyncModule {}
