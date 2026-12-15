/** Response shapes of the DevTrack API, mirrored from apps/api mappers. */

export type Role = "OWNER" | "ADMIN" | "MEMBER";

export interface Me {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string;
  displayName: string | null;
  avatarUrl: string | null;
  timezone: string;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  role: Role | null;
  createdAt: string;
}

export interface Member {
  id: string;
  userId: string;
  email: string;
  name: string;
  role: Role;
  status: string;
  joinedAt: string | null;
}

export interface Invitation {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
  token: string;
  acceptUrl: string;
}

export type AccountStatus = "ACTIVE" | "REAUTH_REQUIRED" | "DISCONNECTED" | string;

export interface GitHubAccount {
  id: string;
  githubUserId: string;
  login: string;
  name: string | null;
  avatarUrl: string | null;
  status: AccountStatus;
  connectedAt: string;
  lastValidatedAt: string | null;
  disconnectedAt: string | null;
}

export interface GitHubAccounts {
  accounts: GitHubAccount[];
  installUrl: string | null;
}

export interface Repository {
  id: string;
  ownerLogin: string;
  name: string;
  fullName: string;
  description: string | null;
  isPrivate: boolean;
  isFork: boolean;
  isArchived: boolean;
  defaultBranch: string | null;
  htmlUrl: string;
  isSelected: boolean;
  aiAnalysisEnabled: boolean;
  lastSyncedAt: string | null;
  /** Last push on GitHub. */
  pushedAt: string | null;
}

export type SyncStatus = "QUEUED" | "RUNNING" | "COMPLETED" | "PARTIAL" | "FAILED" | "CANCELLED";

export interface SyncJob {
  id: string;
  githubAccountId: string;
  syncType: string;
  status: SyncStatus;
  stage: string | null;
  progress: Record<string, number>;
  warnings: unknown[];
  cancelRequested: boolean;
  lastErrorCode: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export const CATEGORIES = [
  "feature",
  "performance",
  "architecture",
  "bug_fix",
  "integration",
  "infrastructure",
  "testing",
  "security",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export type AnalysisStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED" | "SKIPPED";

export interface PullRequest {
  id: string;
  repository: { id: string; fullName?: string };
  number: number;
  title: string;
  state: "OPEN" | "CLOSED";
  isDraft: boolean;
  isMerged: boolean;
  author: { githubUserId: string; login: string };
  baseBranch: string;
  headBranch: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  mergedAt: string | null;
  additions: number;
  deletions: number;
  changedFiles: number;
  commitsCount: number;
  htmlUrl: string;
  latestAnalysis: { id: string; status: AnalysisStatus; category: Category | null; version: number } | null;
}

export interface Analysis {
  id: string;
  pullRequestId: string;
  status: AnalysisStatus;
  mode: string;
  problem: string | null;
  summary: string | null;
  implementation: ({ description: string } | string)[];
  technologies: string[];
  category: Category | null;
  impact: { description: string | null; verified: boolean; metric: string | null } | null;
  resumeBullet: string | null;
  confidence: number | null;
  limitations: string[] | null;
  evidence?: { filePath: string; changeType: string; startLine: number | null; endLine: number | null; explanation: string }[];
  errorCode: string | null;
  analyzedAt: string | null;
}

export type AchievementStatus = "SUGGESTED" | "APPROVED" | "REJECTED" | "ARCHIVED";

export interface Achievement {
  id: string;
  title: string;
  description: string;
  category: Category | null;
  technologies: string[];
  resumeBullet: string | null;
  status: AchievementStatus;
  userEdited: boolean;
  confidence: number | null;
  companyId: string | null;
  evidence: { pullRequestId: string; number: number; title: string; repository: string; mergedAt: string | null; htmlUrl: string }[];
  createdAt: string;
}

export type DataStatus = "COMPLETE" | "PARTIAL" | "NOT_SYNCED";

export interface HeatmapDay {
  date: string;
  commits: number;
  prsOpened: number;
  prsMerged: number;
  prsClosed: number;
  reviews: number;
  eventCount: number;
  activityScore: number;
  dataStatus: DataStatus;
}

export interface Heatmap {
  year: number;
  timezone: string;
  coverage: { status: DataStatus; completeThrough: string | null; accounts?: number; syncedAccounts?: number };
  days: HeatmapDay[];
}

export interface Rollup {
  period: string;
  from: string;
  to: string;
  periods: { periodStart: string; commits: number; prsOpened: number; prsMerged: number; prsClosed: number; reviews: number; eventCount: number }[];
}

export type PeriodType = "DAILY" | "WEEKLY" | "MONTHLY" | "QUARTERLY" | "YEARLY";

export interface JournalContent {
  headline: string;
  summary: string;
  highlights: { text: string; pullRequestIds: string[] }[];
  themes?: string[];
}

export interface Summary {
  id: string;
  periodType: PeriodType;
  periodStart: string;
  periodEnd: string;
  status: "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED";
  stale: boolean;
  content: JournalContent | null;
  userEdited: boolean;
  errorCode: string | null;
  generatedAt: string | null;
}

export interface Resume {
  id: string;
  title: string;
  targetRole: string | null;
  status: "DRAFT" | "GENERATING" | "READY" | "FAILED";
  bullets: { id: string; text: string; achievementId: string | null; userEdited: boolean; sortOrder: number }[];
  errorCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Company {
  id: string;
  name: string;
  description: string | null;
  startDate: string | null;
  endDate: string | null;
  isCurrent: boolean;
}

export type ConsentScope = "PR_DIFF_ANALYSIS" | "PR_METADATA_ANALYSIS" | "JOURNAL_GENERATION" | "RESUME_GENERATION";

export interface ConsentPolicy {
  version: string;
  provider: string;
  summary: string;
  scopes: Record<ConsentScope, string>;
  retention: string;
  revocation: string;
}

export interface Consent {
  id: string;
  scope: ConsentScope;
  status: "GRANTED" | "REVOKED";
  policyVersion: string;
  current: boolean;
  grantedAt: string | null;
  revokedAt: string | null;
}

export interface PrivacySettings {
  metadataOnlyMode: boolean;
  includeReviewComments: boolean;
  retainAnalysisOnRevoke: boolean;
}

export interface Usage {
  periodStart: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  monthlyTokenLimit: number;
}
