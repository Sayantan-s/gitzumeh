-- CreateEnum
CREATE TYPE "WorkspaceType" AS ENUM ('PERSONAL', 'TEAM');

-- CreateEnum
CREATE TYPE "MembershipRole" AS ENUM ('OWNER', 'ADMIN', 'MEMBER');

-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'INVITED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "GitHubConnectionStatus" AS ENUM ('ACTIVE', 'REAUTH_REQUIRED', 'DISCONNECTED');

-- CreateEnum
CREATE TYPE "SyncStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SyncType" AS ENUM ('INITIAL', 'INCREMENTAL', 'MANUAL');

-- CreateEnum
CREATE TYPE "PullRequestState" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "PatchStatus" AS ENUM ('AVAILABLE', 'UNAVAILABLE', 'TRUNCATED', 'METADATA_ONLY', 'FAILED');

-- CreateEnum
CREATE TYPE "ActivityEventType" AS ENUM ('PR_OPENED', 'PR_MERGED', 'PR_CLOSED', 'COMMIT_AUTHORED', 'REVIEW_SUBMITTED');

-- CreateEnum
CREATE TYPE "AnalysisStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "AnalysisOutcome" AS ENUM ('SKIPPED_NO_CONSENT', 'SKIPPED_REPOSITORY_EXCLUDED', 'SKIPPED_NO_PATCH', 'SKIPPED_UNSUPPORTED_CONTENT', 'SKIPPED_USAGE_LIMIT', 'FAILED_REDACTION', 'FAILED_PROVIDER', 'FAILED_VALIDATION', 'COMPLETED');

-- CreateEnum
CREATE TYPE "AnalysisMode" AS ENUM ('DIFF_AND_METADATA', 'METADATA_ONLY');

-- CreateEnum
CREATE TYPE "ConsentScope" AS ENUM ('PR_DIFF_ANALYSIS', 'PR_METADATA_ANALYSIS', 'JOURNAL_GENERATION', 'RESUME_GENERATION');

-- CreateEnum
CREATE TYPE "ConsentStatus" AS ENUM ('GRANTED', 'REVOKED');

-- CreateEnum
CREATE TYPE "AchievementStatus" AS ENUM ('SUGGESTED', 'APPROVED', 'REJECTED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "AchievementSource" AS ENUM ('SYSTEM', 'USER');

-- CreateEnum
CREATE TYPE "SummaryPeriodType" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "GenerationStatus" AS ENUM ('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "ResumeStatus" AS ENUM ('DRAFT', 'GENERATING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "WebhookStatus" AS ENUM ('RECEIVED', 'QUEUED', 'PROCESSED', 'IGNORED', 'FAILED');

-- CreateEnum
CREATE TYPE "PrivacyRequestStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "UsageKind" AS ENUM ('PR_ANALYSIS', 'ACHIEVEMENT', 'JOURNAL', 'RESUME');

-- CreateTable
CREATE TABLE "user" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session" (
    "id" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "userId" TEXT NOT NULL,

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "idToken" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3),
    "refreshTokenExpiresAt" TIMESTAMP(3),
    "scope" TEXT,
    "password" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserProfile" (
    "id" TEXT NOT NULL,
    "displayName" TEXT,
    "avatarUrl" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Workspace" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "type" "WorkspaceType" NOT NULL DEFAULT 'PERSONAL',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "Workspace_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Membership" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "MembershipRole" NOT NULL DEFAULT 'MEMBER',
    "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "joinedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invitation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "MembershipRole" NOT NULL DEFAULT 'MEMBER',
    "tokenHash" TEXT NOT NULL,
    "invitedByUserId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Company" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "startDate" DATE,
    "endDate" DATE,
    "isCurrent" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyGitHubAccount" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "githubAccountId" TEXT NOT NULL,
    "validFrom" DATE,
    "validTo" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyGitHubAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyRepository" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "validFrom" DATE,
    "validTo" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyRepository_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OAuthState" (
    "id" TEXT NOT NULL,
    "stateHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "flow" TEXT NOT NULL,
    "accountId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OAuthState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GitHubAccount" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "connectedByUserId" TEXT NOT NULL,
    "githubUserId" BIGINT NOT NULL,
    "login" TEXT NOT NULL,
    "name" TEXT,
    "avatarUrl" TEXT,
    "encryptedAccessToken" BYTEA,
    "encryptedRefreshToken" BYTEA,
    "encryptionKeyVersion" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "refreshTokenExpiresAt" TIMESTAMP(3),
    "status" "GitHubConnectionStatus" NOT NULL DEFAULT 'ACTIVE',
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastValidatedAt" TIMESTAMP(3),
    "disconnectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GitHubAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GitHubInstallation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "githubInstallationId" BIGINT NOT NULL,
    "accountLogin" TEXT NOT NULL,
    "accountType" TEXT NOT NULL,
    "repositorySelection" TEXT,
    "suspendedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GitHubInstallation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Repository" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "githubRepositoryId" BIGINT NOT NULL,
    "ownerLogin" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "description" TEXT,
    "isPrivate" BOOLEAN NOT NULL DEFAULT false,
    "isFork" BOOLEAN NOT NULL DEFAULT false,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "defaultBranch" TEXT,
    "htmlUrl" TEXT NOT NULL,
    "isSelected" BOOLEAN NOT NULL DEFAULT false,
    "aiAnalysisEnabled" BOOLEAN NOT NULL DEFAULT false,
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "Repository_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RepositoryAccess" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "githubAccountId" TEXT NOT NULL,
    "githubInstallationId" BIGINT,
    "permissions" JSONB,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RepositoryAccess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PullRequest" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "githubPullRequestId" BIGINT NOT NULL,
    "number" INTEGER NOT NULL,
    "nodeId" TEXT,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "state" "PullRequestState" NOT NULL,
    "isDraft" BOOLEAN NOT NULL DEFAULT false,
    "isMerged" BOOLEAN NOT NULL DEFAULT false,
    "authorGithubUserId" BIGINT,
    "authorLogin" TEXT,
    "baseBranch" TEXT,
    "headBranch" TEXT,
    "createdAtGithub" TIMESTAMP(3) NOT NULL,
    "updatedAtGithub" TIMESTAMP(3) NOT NULL,
    "closedAtGithub" TIMESTAMP(3),
    "mergedAtGithub" TIMESTAMP(3),
    "additions" INTEGER,
    "deletions" INTEGER,
    "changedFiles" INTEGER,
    "commitsCount" INTEGER,
    "htmlUrl" TEXT NOT NULL,
    "lastFetchedAt" TIMESTAMP(3),
    "detailsFetchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PullRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PullRequestCommit" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "pullRequestId" TEXT NOT NULL,
    "githubSha" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "authorName" TEXT,
    "authorEmail" TEXT,
    "authorGithubUserId" BIGINT,
    "authorLogin" TEXT,
    "committerGithubUserId" BIGINT,
    "authoredAt" TIMESTAMP(3),
    "committedAt" TIMESTAMP(3),
    "htmlUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PullRequestCommit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PullRequestFile" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "pullRequestId" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "previousFilename" TEXT,
    "status" TEXT NOT NULL,
    "additions" INTEGER,
    "deletions" INTEGER,
    "changes" INTEGER,
    "patchStatus" "PatchStatus" NOT NULL DEFAULT 'UNAVAILABLE',
    "patchHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PullRequestFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PullRequestReview" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "pullRequestId" TEXT NOT NULL,
    "githubReviewId" BIGINT NOT NULL,
    "reviewerGithubUserId" BIGINT,
    "reviewerLogin" TEXT,
    "state" TEXT NOT NULL,
    "body" TEXT,
    "submittedAt" TIMESTAMP(3),
    "htmlUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PullRequestReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityEvent" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "githubAccountId" TEXT NOT NULL,
    "repositoryId" TEXT,
    "pullRequestId" TEXT,
    "eventType" "ActivityEventType" NOT NULL,
    "eventAt" TIMESTAMP(3) NOT NULL,
    "actorGithubUserId" BIGINT,
    "sourceId" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AIConsent" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "scope" "ConsentScope" NOT NULL,
    "status" "ConsentStatus" NOT NULL,
    "policyVersion" TEXT NOT NULL,
    "grantedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AIConsent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrivacySettings" (
    "workspaceId" TEXT NOT NULL,
    "metadataOnlyMode" BOOLEAN NOT NULL DEFAULT false,
    "includeReviewComments" BOOLEAN NOT NULL DEFAULT false,
    "retainAnalysisOnRevoke" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrivacySettings_pkey" PRIMARY KEY ("workspaceId")
);

-- CreateTable
CREATE TABLE "CodeAnalysis" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "pullRequestId" TEXT NOT NULL,
    "analysisVersion" INTEGER NOT NULL,
    "mode" "AnalysisMode" NOT NULL DEFAULT 'DIFF_AND_METADATA',
    "status" "AnalysisStatus" NOT NULL DEFAULT 'PENDING',
    "outcome" "AnalysisOutcome",
    "problem" TEXT,
    "summary" TEXT,
    "implementation" JSONB,
    "technologies" TEXT[],
    "category" TEXT,
    "impactDescription" TEXT,
    "impactVerified" BOOLEAN NOT NULL DEFAULT false,
    "impactMetric" TEXT,
    "resumeBullet" TEXT,
    "confidence" DOUBLE PRECISION,
    "limitations" TEXT[],
    "provider" TEXT,
    "model" TEXT,
    "promptVersion" TEXT,
    "schemaVersion" TEXT,
    "consentId" TEXT,
    "requestedByUserId" TEXT,
    "analyzedAt" TIMESTAMP(3),
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CodeAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnalysisRun" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "codeAnalysisId" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "schemaVersion" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "estimatedCostUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "chunks" INTEGER NOT NULL DEFAULT 0,
    "filesSubmitted" INTEGER NOT NULL DEFAULT 0,
    "filesSkipped" INTEGER NOT NULL DEFAULT 0,
    "redactions" INTEGER NOT NULL DEFAULT 0,
    "consentId" TEXT,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnalysisRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnalysisEvidence" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "codeAnalysisId" TEXT NOT NULL,
    "pullRequestFileId" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "changeType" TEXT NOT NULL,
    "startLine" INTEGER,
    "endLine" INTEGER,
    "explanation" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnalysisEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Achievement" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "companyId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT,
    "technologies" TEXT[],
    "resumeBullet" TEXT,
    "status" "AchievementStatus" NOT NULL DEFAULT 'SUGGESTED',
    "source" "AchievementSource" NOT NULL DEFAULT 'SYSTEM',
    "userEdited" BOOLEAN NOT NULL DEFAULT false,
    "confidence" DOUBLE PRECISION,
    "groupingKey" TEXT,
    "model" TEXT,
    "promptVersion" TEXT,
    "createdBy" TEXT NOT NULL,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Achievement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AchievementEvidence" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "achievementId" TEXT NOT NULL,
    "pullRequestId" TEXT NOT NULL,
    "relationship" TEXT NOT NULL DEFAULT 'SUPPORTING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AchievementEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkSummary" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "companyId" TEXT,
    "periodType" "SummaryPeriodType" NOT NULL,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "timezone" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "content" JSONB,
    "userEditedContent" JSONB,
    "status" "GenerationStatus" NOT NULL DEFAULT 'QUEUED',
    "stale" BOOLEAN NOT NULL DEFAULT false,
    "model" TEXT,
    "promptVersion" TEXT,
    "errorCode" TEXT,
    "requestedByUserId" TEXT,
    "generatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkSummary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResumeDocument" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "targetRole" TEXT,
    "companyIds" TEXT[],
    "content" JSONB,
    "status" "ResumeStatus" NOT NULL DEFAULT 'DRAFT',
    "model" TEXT,
    "promptVersion" TEXT,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResumeDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResumeBullet" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "resumeDocumentId" TEXT NOT NULL,
    "companyId" TEXT,
    "achievementId" TEXT,
    "text" TEXT NOT NULL,
    "userEdited" BOOLEAN NOT NULL DEFAULT false,
    "evidencePullRequestIds" TEXT[],
    "sortOrder" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResumeBullet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncJob" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "githubAccountId" TEXT NOT NULL,
    "status" "SyncStatus" NOT NULL DEFAULT 'QUEUED',
    "syncType" "SyncType" NOT NULL,
    "repositoryIds" TEXT[],
    "stage" TEXT NOT NULL DEFAULT 'QUEUED',
    "progress" JSONB,
    "warnings" JSONB,
    "requestedByUserId" TEXT,
    "cancelRequestedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "heartbeatAt" TIMESTAMP(3),
    "lastErrorCode" TEXT,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SyncJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncCheckpoint" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "syncJobId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "cursor" TEXT,
    "page" INTEGER,
    "updatedSince" TIMESTAMP(3),
    "lastProcessedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SyncCheckpoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "eventName" TEXT NOT NULL,
    "action" TEXT,
    "installationId" BIGINT,
    "repositoryGithubId" BIGINT,
    "pullRequestNumber" INTEGER,
    "payloadHash" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "status" "WebhookStatus" NOT NULL DEFAULT 'RECEIVED',
    "errorCode" TEXT,

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeadLetter" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT,
    "queue" TEXT NOT NULL,
    "jobName" TEXT NOT NULL,
    "jobId" TEXT,
    "payload" JSONB NOT NULL,
    "errorCode" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "DeadLetter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "metadata" JSONB,
    "requestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsageRecord" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT,
    "kind" "UsageKind" NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL,
    "outputTokens" INTEGER NOT NULL,
    "estimatedCostUsd" DECIMAL(12,6) NOT NULL,
    "entityId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsageRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrivacyRequest" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "requestedByUserId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "scope" JSONB,
    "status" "PrivacyRequestStatus" NOT NULL DEFAULT 'PENDING',
    "result" JSONB,
    "errorCode" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrivacyRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_email_key" ON "user"("email");

-- CreateIndex
CREATE UNIQUE INDEX "session_token_key" ON "session"("token");

-- CreateIndex
CREATE INDEX "session_userId_idx" ON "session"("userId");

-- CreateIndex
CREATE INDEX "account_userId_idx" ON "account"("userId");

-- CreateIndex
CREATE INDEX "verification_identifier_idx" ON "verification"("identifier");

-- CreateIndex
CREATE UNIQUE INDEX "Workspace_slug_key" ON "Workspace"("slug");

-- CreateIndex
CREATE INDEX "Membership_userId_status_idx" ON "Membership"("userId", "status");

-- CreateIndex
CREATE INDEX "Membership_workspaceId_role_status_idx" ON "Membership"("workspaceId", "role", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_workspaceId_userId_key" ON "Membership"("workspaceId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_workspaceId_id_key" ON "Membership"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_tokenHash_key" ON "Invitation"("tokenHash");

-- CreateIndex
CREATE INDEX "Invitation_workspaceId_email_idx" ON "Invitation"("workspaceId", "email");

-- CreateIndex
CREATE INDEX "Company_workspaceId_archivedAt_idx" ON "Company"("workspaceId", "archivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Company_workspaceId_id_key" ON "Company"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "CompanyGitHubAccount_workspaceId_companyId_idx" ON "CompanyGitHubAccount"("workspaceId", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyGitHubAccount_companyId_githubAccountId_key" ON "CompanyGitHubAccount"("companyId", "githubAccountId");

-- CreateIndex
CREATE INDEX "CompanyRepository_workspaceId_companyId_idx" ON "CompanyRepository"("workspaceId", "companyId");

-- CreateIndex
CREATE INDEX "CompanyRepository_workspaceId_repositoryId_idx" ON "CompanyRepository"("workspaceId", "repositoryId");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyRepository_companyId_repositoryId_key" ON "CompanyRepository"("companyId", "repositoryId");

-- CreateIndex
CREATE UNIQUE INDEX "OAuthState_stateHash_key" ON "OAuthState"("stateHash");

-- CreateIndex
CREATE INDEX "OAuthState_expiresAt_idx" ON "OAuthState"("expiresAt");

-- CreateIndex
CREATE INDEX "GitHubAccount_workspaceId_status_idx" ON "GitHubAccount"("workspaceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "GitHubAccount_workspaceId_githubUserId_key" ON "GitHubAccount"("workspaceId", "githubUserId");

-- CreateIndex
CREATE UNIQUE INDEX "GitHubAccount_workspaceId_id_key" ON "GitHubAccount"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "GitHubInstallation_githubInstallationId_idx" ON "GitHubInstallation"("githubInstallationId");

-- CreateIndex
CREATE UNIQUE INDEX "GitHubInstallation_workspaceId_githubInstallationId_key" ON "GitHubInstallation"("workspaceId", "githubInstallationId");

-- CreateIndex
CREATE INDEX "Repository_workspaceId_isSelected_idx" ON "Repository"("workspaceId", "isSelected");

-- CreateIndex
CREATE INDEX "Repository_workspaceId_fullName_idx" ON "Repository"("workspaceId", "fullName");

-- CreateIndex
CREATE UNIQUE INDEX "Repository_workspaceId_githubRepositoryId_key" ON "Repository"("workspaceId", "githubRepositoryId");

-- CreateIndex
CREATE UNIQUE INDEX "Repository_workspaceId_id_key" ON "Repository"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "RepositoryAccess_workspaceId_githubAccountId_idx" ON "RepositoryAccess"("workspaceId", "githubAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "RepositoryAccess_repositoryId_githubAccountId_key" ON "RepositoryAccess"("repositoryId", "githubAccountId");

-- CreateIndex
CREATE INDEX "PullRequest_workspaceId_createdAtGithub_idx" ON "PullRequest"("workspaceId", "createdAtGithub");

-- CreateIndex
CREATE INDEX "PullRequest_workspaceId_mergedAtGithub_idx" ON "PullRequest"("workspaceId", "mergedAtGithub");

-- CreateIndex
CREATE INDEX "PullRequest_workspaceId_updatedAtGithub_idx" ON "PullRequest"("workspaceId", "updatedAtGithub");

-- CreateIndex
CREATE INDEX "PullRequest_repositoryId_state_idx" ON "PullRequest"("repositoryId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "PullRequest_repositoryId_number_key" ON "PullRequest"("repositoryId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "PullRequest_workspaceId_id_key" ON "PullRequest"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "PullRequestCommit_workspaceId_authoredAt_idx" ON "PullRequestCommit"("workspaceId", "authoredAt");

-- CreateIndex
CREATE UNIQUE INDEX "PullRequestCommit_pullRequestId_githubSha_key" ON "PullRequestCommit"("pullRequestId", "githubSha");

-- CreateIndex
CREATE INDEX "PullRequestFile_workspaceId_pullRequestId_idx" ON "PullRequestFile"("workspaceId", "pullRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "PullRequestFile_pullRequestId_filename_key" ON "PullRequestFile"("pullRequestId", "filename");

-- CreateIndex
CREATE UNIQUE INDEX "PullRequestFile_workspaceId_id_key" ON "PullRequestFile"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "PullRequestReview_workspaceId_submittedAt_idx" ON "PullRequestReview"("workspaceId", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PullRequestReview_pullRequestId_githubReviewId_key" ON "PullRequestReview"("pullRequestId", "githubReviewId");

-- CreateIndex
CREATE INDEX "ActivityEvent_workspaceId_eventAt_idx" ON "ActivityEvent"("workspaceId", "eventAt");

-- CreateIndex
CREATE INDEX "ActivityEvent_workspaceId_eventType_eventAt_idx" ON "ActivityEvent"("workspaceId", "eventType", "eventAt");

-- CreateIndex
CREATE INDEX "ActivityEvent_workspaceId_repositoryId_eventAt_idx" ON "ActivityEvent"("workspaceId", "repositoryId", "eventAt");

-- CreateIndex
CREATE UNIQUE INDEX "ActivityEvent_workspaceId_githubAccountId_eventType_sourceI_key" ON "ActivityEvent"("workspaceId", "githubAccountId", "eventType", "sourceId");

-- CreateIndex
CREATE INDEX "AIConsent_workspaceId_userId_scope_status_idx" ON "AIConsent"("workspaceId", "userId", "scope", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AIConsent_workspaceId_id_key" ON "AIConsent"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "CodeAnalysis_workspaceId_status_idx" ON "CodeAnalysis"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "CodeAnalysis_workspaceId_category_idx" ON "CodeAnalysis"("workspaceId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "CodeAnalysis_pullRequestId_analysisVersion_key" ON "CodeAnalysis"("pullRequestId", "analysisVersion");

-- CreateIndex
CREATE UNIQUE INDEX "CodeAnalysis_workspaceId_id_key" ON "CodeAnalysis"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "AnalysisRun_workspaceId_createdAt_idx" ON "AnalysisRun"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "AnalysisEvidence_workspaceId_codeAnalysisId_idx" ON "AnalysisEvidence"("workspaceId", "codeAnalysisId");

-- CreateIndex
CREATE INDEX "Achievement_workspaceId_status_companyId_idx" ON "Achievement"("workspaceId", "status", "companyId");

-- CreateIndex
CREATE INDEX "Achievement_workspaceId_groupingKey_idx" ON "Achievement"("workspaceId", "groupingKey");

-- CreateIndex
CREATE UNIQUE INDEX "Achievement_workspaceId_id_key" ON "Achievement"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "AchievementEvidence_workspaceId_pullRequestId_idx" ON "AchievementEvidence"("workspaceId", "pullRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "AchievementEvidence_achievementId_pullRequestId_key" ON "AchievementEvidence"("achievementId", "pullRequestId");

-- CreateIndex
CREATE INDEX "WorkSummary_workspaceId_periodType_periodStart_idx" ON "WorkSummary"("workspaceId", "periodType", "periodStart");

-- CreateIndex
CREATE UNIQUE INDEX "WorkSummary_workspaceId_id_key" ON "WorkSummary"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "ResumeDocument_workspaceId_userId_idx" ON "ResumeDocument"("workspaceId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "ResumeDocument_workspaceId_id_key" ON "ResumeDocument"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "ResumeBullet_workspaceId_resumeDocumentId_sortOrder_idx" ON "ResumeBullet"("workspaceId", "resumeDocumentId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "ResumeBullet_workspaceId_id_key" ON "ResumeBullet"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "SyncJob_workspaceId_status_createdAt_idx" ON "SyncJob"("workspaceId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "SyncJob_githubAccountId_status_idx" ON "SyncJob"("githubAccountId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SyncJob_workspaceId_id_key" ON "SyncJob"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SyncCheckpoint_syncJobId_repositoryId_resourceType_key" ON "SyncCheckpoint"("syncJobId", "repositoryId", "resourceType");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEvent_deliveryId_key" ON "WebhookEvent"("deliveryId");

-- CreateIndex
CREATE INDEX "WebhookEvent_status_receivedAt_idx" ON "WebhookEvent"("status", "receivedAt");

-- CreateIndex
CREATE INDEX "DeadLetter_queue_createdAt_idx" ON "DeadLetter"("queue", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_workspaceId_createdAt_idx" ON "AuditLog"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_workspaceId_entityType_entityId_idx" ON "AuditLog"("workspaceId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "UsageRecord_workspaceId_createdAt_idx" ON "UsageRecord"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "PrivacyRequest_workspaceId_kind_createdAt_idx" ON "PrivacyRequest"("workspaceId", "kind", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PrivacyRequest_workspaceId_id_key" ON "PrivacyRequest"("workspaceId", "id");

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account" ADD CONSTRAINT "account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserProfile" ADD CONSTRAINT "UserProfile_id_fkey" FOREIGN KEY ("id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Company" ADD CONSTRAINT "Company_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyGitHubAccount" ADD CONSTRAINT "CompanyGitHubAccount_workspaceId_companyId_fkey" FOREIGN KEY ("workspaceId", "companyId") REFERENCES "Company"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyGitHubAccount" ADD CONSTRAINT "CompanyGitHubAccount_workspaceId_githubAccountId_fkey" FOREIGN KEY ("workspaceId", "githubAccountId") REFERENCES "GitHubAccount"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyRepository" ADD CONSTRAINT "CompanyRepository_workspaceId_companyId_fkey" FOREIGN KEY ("workspaceId", "companyId") REFERENCES "Company"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyRepository" ADD CONSTRAINT "CompanyRepository_workspaceId_repositoryId_fkey" FOREIGN KEY ("workspaceId", "repositoryId") REFERENCES "Repository"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GitHubAccount" ADD CONSTRAINT "GitHubAccount_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GitHubInstallation" ADD CONSTRAINT "GitHubInstallation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Repository" ADD CONSTRAINT "Repository_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepositoryAccess" ADD CONSTRAINT "RepositoryAccess_workspaceId_repositoryId_fkey" FOREIGN KEY ("workspaceId", "repositoryId") REFERENCES "Repository"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepositoryAccess" ADD CONSTRAINT "RepositoryAccess_workspaceId_githubAccountId_fkey" FOREIGN KEY ("workspaceId", "githubAccountId") REFERENCES "GitHubAccount"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PullRequest" ADD CONSTRAINT "PullRequest_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PullRequest" ADD CONSTRAINT "PullRequest_workspaceId_repositoryId_fkey" FOREIGN KEY ("workspaceId", "repositoryId") REFERENCES "Repository"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PullRequestCommit" ADD CONSTRAINT "PullRequestCommit_workspaceId_pullRequestId_fkey" FOREIGN KEY ("workspaceId", "pullRequestId") REFERENCES "PullRequest"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PullRequestFile" ADD CONSTRAINT "PullRequestFile_workspaceId_pullRequestId_fkey" FOREIGN KEY ("workspaceId", "pullRequestId") REFERENCES "PullRequest"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PullRequestReview" ADD CONSTRAINT "PullRequestReview_workspaceId_pullRequestId_fkey" FOREIGN KEY ("workspaceId", "pullRequestId") REFERENCES "PullRequest"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityEvent" ADD CONSTRAINT "ActivityEvent_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityEvent" ADD CONSTRAINT "ActivityEvent_workspaceId_githubAccountId_fkey" FOREIGN KEY ("workspaceId", "githubAccountId") REFERENCES "GitHubAccount"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityEvent" ADD CONSTRAINT "ActivityEvent_workspaceId_pullRequestId_fkey" FOREIGN KEY ("workspaceId", "pullRequestId") REFERENCES "PullRequest"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AIConsent" ADD CONSTRAINT "AIConsent_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrivacySettings" ADD CONSTRAINT "PrivacySettings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CodeAnalysis" ADD CONSTRAINT "CodeAnalysis_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CodeAnalysis" ADD CONSTRAINT "CodeAnalysis_workspaceId_pullRequestId_fkey" FOREIGN KEY ("workspaceId", "pullRequestId") REFERENCES "PullRequest"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalysisRun" ADD CONSTRAINT "AnalysisRun_workspaceId_codeAnalysisId_fkey" FOREIGN KEY ("workspaceId", "codeAnalysisId") REFERENCES "CodeAnalysis"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalysisEvidence" ADD CONSTRAINT "AnalysisEvidence_workspaceId_codeAnalysisId_fkey" FOREIGN KEY ("workspaceId", "codeAnalysisId") REFERENCES "CodeAnalysis"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalysisEvidence" ADD CONSTRAINT "AnalysisEvidence_workspaceId_pullRequestFileId_fkey" FOREIGN KEY ("workspaceId", "pullRequestFileId") REFERENCES "PullRequestFile"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Achievement" ADD CONSTRAINT "Achievement_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Achievement" ADD CONSTRAINT "Achievement_workspaceId_companyId_fkey" FOREIGN KEY ("workspaceId", "companyId") REFERENCES "Company"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AchievementEvidence" ADD CONSTRAINT "AchievementEvidence_workspaceId_achievementId_fkey" FOREIGN KEY ("workspaceId", "achievementId") REFERENCES "Achievement"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AchievementEvidence" ADD CONSTRAINT "AchievementEvidence_workspaceId_pullRequestId_fkey" FOREIGN KEY ("workspaceId", "pullRequestId") REFERENCES "PullRequest"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkSummary" ADD CONSTRAINT "WorkSummary_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResumeDocument" ADD CONSTRAINT "ResumeDocument_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResumeBullet" ADD CONSTRAINT "ResumeBullet_workspaceId_resumeDocumentId_fkey" FOREIGN KEY ("workspaceId", "resumeDocumentId") REFERENCES "ResumeDocument"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResumeBullet" ADD CONSTRAINT "ResumeBullet_workspaceId_achievementId_fkey" FOREIGN KEY ("workspaceId", "achievementId") REFERENCES "Achievement"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncJob" ADD CONSTRAINT "SyncJob_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncJob" ADD CONSTRAINT "SyncJob_workspaceId_githubAccountId_fkey" FOREIGN KEY ("workspaceId", "githubAccountId") REFERENCES "GitHubAccount"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncCheckpoint" ADD CONSTRAINT "SyncCheckpoint_workspaceId_syncJobId_fkey" FOREIGN KEY ("workspaceId", "syncJobId") REFERENCES "SyncJob"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncCheckpoint" ADD CONSTRAINT "SyncCheckpoint_workspaceId_repositoryId_fkey" FOREIGN KEY ("workspaceId", "repositoryId") REFERENCES "Repository"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsageRecord" ADD CONSTRAINT "UsageRecord_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrivacyRequest" ADD CONSTRAINT "PrivacyRequest_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
