import { Module } from '@nestjs/common';
import { ConsentCoreService } from '../consent/consent-core.service.js';
import { AnalysisScheduler } from './analysis-scheduler.service.js';
import { SummaryStaleMarker } from '../journal/stale-marker.service.js';

/** Analysis scheduling shared by sync (auto-enqueue) and the HTTP API. */
@Module({
  providers: [ConsentCoreService, AnalysisScheduler, SummaryStaleMarker],
  exports: [ConsentCoreService, AnalysisScheduler, SummaryStaleMarker],
})
export class CodeAnalysisCoreModule {}
