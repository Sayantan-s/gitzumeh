import type { Provider, Type } from '@nestjs/common';
import { AchievementGenerator } from '../achievements/achievement-generator.service.js';
import { AchievementCompanyResolver } from '../achievements/company-resolver.service.js';
import { ActivityRepository } from '../activity/activity.repository.js';
import { AiModule } from '../ai/ai.module.js';
import { CodeAnalysisCoreModule } from '../code-analysis/code-analysis-core.module.js';
import { PrAnalyzer } from '../code-analysis/pr-analyzer.service.js';
import { JournalGenerator } from '../journal/journal-generator.service.js';
import { PrivacyWorker } from '../privacy/privacy-worker.service.js';
import { ResumeGenerator } from '../resume/resume-generator.service.js';
import { AnalysisProcessor } from './analysis.processor.js';
import {
  AchievementProcessor,
  JournalProcessor,
  PrivacyProcessor,
  ResumeProcessor,
} from './generation.processors.js';

/** Feature processors beyond GitHub sync: analysis, achievements, journal, resume, privacy. */
export const WORKER_FEATURES: { imports: Type[]; providers: Provider[] } = {
  imports: [AiModule, CodeAnalysisCoreModule],
  providers: [
    PrAnalyzer,
    AnalysisProcessor,
    AchievementGenerator,
    AchievementCompanyResolver,
    AchievementProcessor,
    ActivityRepository,
    JournalGenerator,
    JournalProcessor,
    ResumeGenerator,
    ResumeProcessor,
    PrivacyWorker,
    PrivacyProcessor,
  ],
};
