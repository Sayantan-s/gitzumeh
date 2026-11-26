import type { JobsOptions } from 'bullmq';

export const QueueName = {
  GITHUB_DISCOVERY: 'github-discovery',
  GITHUB_SYNC: 'github-sync',
  GITHUB_WEBHOOKS: 'github-webhooks',
  CODE_ANALYSIS: 'code-analysis',
  ACHIEVEMENT: 'achievement',
  JOURNAL: 'journal',
  RESUME: 'resume',
  PRIVACY: 'privacy',
  MAINTENANCE: 'maintenance',
} as const;
export type QueueName = (typeof QueueName)[keyof typeof QueueName];

export const ALL_QUEUES = Object.values(QueueName);

/**
 * Retries with exponential backoff (BullMQ adds jitter through `jitter`), bounded
 * attempts, and bounded retention so Redis memory doesn't grow with every job.
 * PostgreSQL holds the durable job state; Redis only schedules.
 */
export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 5_000, jitter: 0.5 },
  removeOnComplete: { age: 24 * 3600, count: 1000 },
  removeOnFail: { age: 7 * 24 * 3600, count: 5000 },
};

/** Fields every workspace job carries (sync-engine.md §5). Never tokens or code. */
export interface BaseJob {
  v: 1;
  workspaceId: string;
  requestedByUserId?: string | null;
  requestId?: string | null;
}

export interface DiscoverRepositoriesJob extends BaseJob {
  githubAccountId: string;
}

export interface SyncAccountJob extends BaseJob {
  githubAccountId: string;
  syncJobId: string;
}

export interface SyncRepositoryJob extends BaseJob {
  syncJobId: string;
  repositoryId: string;
}

export interface SyncPullRequestJob extends BaseJob {
  syncJobId?: string | null;
  repositoryId: string;
  githubAccountId: string;
  number: number;
}

export interface WebhookJob {
  v: 1;
  webhookEventId: string;
}

export interface AnalyzePullRequestJob extends BaseJob {
  codeAnalysisId: string;
}

export interface AchievementRefreshJob extends BaseJob {}

export interface JournalJob extends BaseJob {
  summaryId: string;
}

export interface ResumeJob extends BaseJob {
  resumeId: string;
}

export interface PrivacyJob extends BaseJob {
  privacyRequestId: string;
}

export const JobName = {
  DISCOVER_REPOSITORIES: 'discover-repositories',
  SYNC_ACCOUNT: 'sync-account',
  SYNC_REPOSITORY: 'sync-repository',
  SYNC_PULL_REQUEST: 'sync-pull-request',
  PROCESS_WEBHOOK: 'process-webhook',
  ANALYZE_PULL_REQUEST: 'analyze-pull-request',
  REFRESH_ACHIEVEMENTS: 'refresh-achievements',
  GENERATE_SUMMARY: 'generate-summary',
  GENERATE_RESUME: 'generate-resume',
  EXPORT_DATA: 'export-data',
  DELETE_DATA: 'delete-data',
  RECOVER_STALE_SYNCS: 'recover-stale-syncs',
  RECONCILE_ACCOUNTS: 'reconcile-accounts',
  PURGE_EXPIRED: 'purge-expired',
  QUEUE_HEALTH: 'queue-health',
} as const;
