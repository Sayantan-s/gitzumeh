import { Module } from '@nestjs/common';
import { ActivityRecorder } from '../activity/activity-recorder.service.js';
import { CodeAnalysisCoreModule } from '../code-analysis/code-analysis-core.module.js';
import { GitHubCoreModule } from '../github/github-core.module.js';
import { PullRequestSyncService } from './pull-request-sync.service.js';
import { SyncRunner } from './sync-runner.service.js';
import { SyncScheduler } from './sync-scheduler.service.js';

@Module({
  imports: [GitHubCoreModule, CodeAnalysisCoreModule],
  providers: [
    SyncScheduler,
    SyncRunner,
    PullRequestSyncService,
    ActivityRecorder,
  ],
  exports: [
    SyncScheduler,
    SyncRunner,
    PullRequestSyncService,
    ActivityRecorder,
  ],
})
export class SyncCoreModule {}
