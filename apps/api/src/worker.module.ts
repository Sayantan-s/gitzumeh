import { Module } from '@nestjs/common';
import { CoreModule } from './core.module.js';
import { GitHubCoreModule } from './github/github-core.module.js';
import { ObserveModule, observeOptions } from './observe.js';
import { SyncCoreModule } from './sync/sync-core.module.js';
import {
  DiscoveryProcessor,
  SyncProcessor,
} from './worker/github.processors.js';
import { MaintenanceProcessor } from './worker/maintenance.processor.js';
import { WebhookProcessor } from './worker/webhook.processor.js';
import { WORKER_FEATURES } from './worker/worker-features.js';

/** The worker process: queue consumers and the maintenance scheduler. No HTTP. */
@Module({
  imports: [
    ObserveModule.forRoot(observeOptions('devtrack-worker')),
    CoreModule,
    GitHubCoreModule,
    SyncCoreModule,
    ...WORKER_FEATURES.imports,
  ],
  providers: [
    DiscoveryProcessor,
    SyncProcessor,
    WebhookProcessor,
    MaintenanceProcessor,
    ...WORKER_FEATURES.providers,
  ],
})
export class WorkerModule {}
