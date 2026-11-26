# DevTrack Database Schema

**Database:** PostgreSQL  
**ORM:** Prisma  
**Design:** Multi-tenant relational model with normalized GitHub source data and versioned AI outputs.

## 1. Design rules

1. `workspaceId` is present on workspace-owned records wherever practical.
2. Every relation between workspace-owned entities must be checked for matching workspace ownership.
3. Use GitHub numeric IDs as stable external identifiers; usernames and repository names can change.
4. Store GitHub event timestamps separately from local ingestion timestamps.
5. Use UTC for timestamps. Convert to the user's IANA timezone for date aggregation.
6. Keep raw GitHub source data to the minimum required for product functionality.
7. Do not store complete source files or full diffs by default.
8. Encrypt GitHub credentials using KMS/envelope encryption.
9. Use soft deletion/archive where auditability or referential integrity requires it.
10. Add `createdAt` and `updatedAt` to mutable domain records.

## 2. Entity groups

### Identity and tenancy
- Better Auth `User`, `Session`, `Account`, and `Verification` tables as required by the selected adapter.
- `UserProfile` (optional application profile).
- `Workspace`.
- `Membership`.

### Employment context
- `Company`.
- `CompanyGitHubAccount`.
- `CompanyRepository`.

### GitHub source data
- `GitHubAccount`.
- `GitHubInstallation` (if GitHub App installation model is used).
- `Repository`.
- `RepositoryAccess` (if one canonical repository is accessible through multiple identities/installations).
- `PullRequest`.
- `PullRequestCommit`.
- `PullRequestFile`.
- `PullRequestReview`.
- `PullRequestComment` (optional).

### Activity
- `ActivityEvent`.
- `DailyActivity`.

### AI and privacy
- `AIConsent`.
- `PrivacySettings`.
- `CodeAnalysis`.
- `AnalysisRun`.
- `AnalysisEvidence`.

### Product outputs
- `Achievement`.
- `AchievementEvidence`.
- `WorkSummary`.
- `ResumeDocument`.
- `ResumeBullet`.

### Operations
- `SyncJob`.
- `SyncCheckpoint`.
- `WebhookEvent`.
- `AuditLog`.
- `UsageRecord`.

## 3. Suggested Prisma schema skeleton

This is a domain-oriented starting point, not a complete production schema. Better Auth adapter models must be generated/merged according to the exact Better Auth version and adapter requirements.

```prisma
enum WorkspaceType {
  PERSONAL
  TEAM
}

enum MembershipRole {
  OWNER
  ADMIN
  MEMBER
}

enum MembershipStatus {
  ACTIVE
  INVITED
  SUSPENDED
}

enum GitHubConnectionStatus {
  ACTIVE
  REAUTH_REQUIRED
  DISCONNECTED
}

enum SyncStatus {
  QUEUED
  RUNNING
  COMPLETED
  PARTIAL
  FAILED
  CANCELLED
}

enum SyncType {
  INITIAL
  INCREMENTAL
  MANUAL
}

enum PullRequestState {
  OPEN
  CLOSED
}

enum AnalysisStatus {
  PENDING
  PROCESSING
  COMPLETED
  FAILED
  SKIPPED
}

enum ConsentScope {
  PR_DIFF_ANALYSIS
  PR_METADATA_ANALYSIS
  JOURNAL_GENERATION
  RESUME_GENERATION
}

enum ConsentStatus {
  GRANTED
  REVOKED
}

enum AchievementStatus {
  SUGGESTED
  APPROVED
  REJECTED
  ARCHIVED
}

enum SummaryPeriodType {
  DAILY
  WEEKLY
  MONTHLY
  QUARTERLY
  YEARLY
}

model UserProfile {
  id          String   @id // Same identifier as Better Auth user ID
  displayName String?
  avatarUrl   String?
  timezone    String   @default("UTC")
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
}

model Workspace {
  id        String        @id @default(cuid())
  name      String
  slug      String        @unique
  type      WorkspaceType @default(PERSONAL)
  createdAt DateTime      @default(now())
  updatedAt DateTime      @updatedAt
  archivedAt DateTime?

  memberships Membership[]
  companies   Company[]
  githubAccounts GitHubAccount[]
}

model Membership {
  id          String           @id @default(cuid())
  workspaceId String
  userId      String
  role        MembershipRole   @default(MEMBER)
  status      MembershipStatus @default(ACTIVE)
  joinedAt    DateTime?
  createdAt   DateTime         @default(now())
  updatedAt   DateTime         @updatedAt

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)

  @@unique([workspaceId, userId])
  @@index([userId, status])
}

model Company {
  id          String   @id @default(cuid())
  workspaceId String
  name        String
  description String?
  startDate   DateTime? @db.Date
  endDate     DateTime? @db.Date
  isCurrent   Boolean  @default(false)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  archivedAt  DateTime?

  workspace Workspace @relation(fields: [workspaceId], references: [id])
  accountMappings CompanyGitHubAccount[]
  repositoryMappings CompanyRepository[]

  @@unique([workspaceId, id])
  @@index([workspaceId, archivedAt])
}

model GitHubAccount {
  id                    String @id @default(cuid())
  workspaceId           String
  githubUserId          BigInt
  login                 String
  name                  String?
  avatarUrl             String?
  encryptedAccessToken  Bytes?
  encryptionKeyVersion  String?
  tokenExpiresAt        DateTime?
  scopes                Json?
  status                GitHubConnectionStatus @default(ACTIVE)
  connectedAt           DateTime @default(now())
  lastValidatedAt       DateTime?
  disconnectedAt        DateTime?
  createdAt             DateTime @default(now())
  updatedAt             DateTime @updatedAt

  workspace Workspace @relation(fields: [workspaceId], references: [id])
  companyMappings CompanyGitHubAccount[]
  repositories Repository[]

  @@unique([workspaceId, githubUserId])
  @@unique([workspaceId, id])
  @@index([workspaceId, status])
}

model CompanyGitHubAccount {
  id              String @id @default(cuid())
  workspaceId     String
  companyId       String
  githubAccountId String
  validFrom       DateTime? @db.Date
  validTo         DateTime? @db.Date
  createdAt       DateTime @default(now())

  company Company @relation(fields: [companyId], references: [id])
  githubAccount GitHubAccount @relation(fields: [githubAccountId], references: [id])

  @@unique([companyId, githubAccountId])
  @@index([workspaceId, companyId])
}

model Repository {
  id                 String   @id @default(cuid())
  workspaceId        String
  githubAccountId    String
  githubRepositoryId BigInt
  ownerLogin         String
  name               String
  fullName           String
  description        String?
  isPrivate          Boolean  @default(false)
  defaultBranch      String?
  htmlUrl            String
  isSelected         Boolean  @default(true)
  lastSyncedAt       DateTime?
  createdAt          DateTime @default(now())
  updatedAt          DateTime @updatedAt
  archivedAt         DateTime?

  githubAccount GitHubAccount @relation(fields: [githubAccountId], references: [id])
  pullRequests PullRequest[]
  companyMappings CompanyRepository[]

  @@unique([githubAccountId, githubRepositoryId])
  @@unique([workspaceId, id])
  @@index([workspaceId, isSelected])
  @@index([workspaceId, fullName])
}

model CompanyRepository {
  id           String @id @default(cuid())
  workspaceId  String
  companyId    String
  repositoryId String
  validFrom    DateTime? @db.Date
  validTo      DateTime? @db.Date
  createdAt    DateTime @default(now())

  company Company @relation(fields: [companyId], references: [id])
  repository Repository @relation(fields: [repositoryId], references: [id])

  @@unique([companyId, repositoryId])
  @@index([workspaceId, companyId])
}

model PullRequest {
  id                   String @id @default(cuid())
  workspaceId          String
  repositoryId         String
  githubPullRequestId  BigInt
  number               Int
  nodeId               String?
  title                String
  body                 String?
  state                PullRequestState
  isMerged             Boolean @default(false)
  authorGithubUserId   BigInt?
  authorLogin          String?
  baseBranch           String?
  headBranch           String?
  createdAtGithub      DateTime
  updatedAtGithub      DateTime
  closedAtGithub       DateTime?
  mergedAtGithub       DateTime?
  additions            Int?
  deletions            Int?
  changedFiles         Int?
  htmlUrl              String
  lastFetchedAt        DateTime?
  createdAt            DateTime @default(now())
  updatedAt            DateTime @updatedAt

  repository Repository @relation(fields: [repositoryId], references: [id])
  commits PullRequestCommit[]
  files PullRequestFile[]
  reviews PullRequestReview[]
  analyses CodeAnalysis[]
  activityEvents ActivityEvent[]
  achievementEvidence AchievementEvidence[]

  @@unique([repositoryId, number])
  @@unique([workspaceId, id])
  @@index([workspaceId, createdAtGithub])
  @@index([workspaceId, mergedAtGithub])
  @@index([repositoryId, state])
}

model PullRequestCommit {
  id                  String @id @default(cuid())
  workspaceId         String
  pullRequestId       String
  githubSha           String
  message             String
  authorName          String?
  authorEmail         String?
  authorGithubUserId  BigInt?
  authoredAt          DateTime?
  committedAt         DateTime?
  htmlUrl             String?
  createdAt           DateTime @default(now())

  pullRequest PullRequest @relation(fields: [pullRequestId], references: [id])

  @@unique([pullRequestId, githubSha])
  @@index([workspaceId, authoredAt])
}

model PullRequestFile {
  id               String @id @default(cuid())
  workspaceId      String
  pullRequestId    String
  filename         String
  previousFilename String?
  status           String
  additions        Int?
  deletions        Int?
  changes          Int?
  patchAvailable   Boolean @default(false)
  patchStorageKey  String?
  patchHash        String?
  createdAt        DateTime @default(now())

  pullRequest PullRequest @relation(fields: [pullRequestId], references: [id])
  evidence AnalysisEvidence[]

  @@index([workspaceId, pullRequestId])
  @@index([pullRequestId, filename])
}

model PullRequestReview {
  id                  String @id @default(cuid())
  workspaceId         String
  pullRequestId       String
  githubReviewId      BigInt
  reviewerGithubUserId BigInt?
  reviewerLogin       String?
  state               String
  body                String?
  submittedAt         DateTime?
  htmlUrl             String?

  pullRequest PullRequest @relation(fields: [pullRequestId], references: [id])

  @@unique([pullRequestId, githubReviewId])
  @@index([workspaceId, submittedAt])
}

model ActivityEvent {
  id                String @id @default(cuid())
  workspaceId       String
  githubAccountId   String
  repositoryId      String?
  pullRequestId     String?
  eventType         String
  eventAt           DateTime
  actorGithubUserId BigInt?
  sourceId          String
  sourceUrl         String?
  metadata          Json?
  createdAt         DateTime @default(now())

  pullRequest PullRequest? @relation(fields: [pullRequestId], references: [id])

  @@unique([workspaceId, eventType, sourceId])
  @@index([workspaceId, eventAt])
  @@index([workspaceId, repositoryId, eventAt])
}

model AIConsent {
  id            String @id @default(cuid())
  workspaceId   String
  userId        String
  scope         ConsentScope
  status        ConsentStatus
  policyVersion String
  grantedAt     DateTime?
  revokedAt     DateTime?
  createdAt     DateTime @default(now())

  @@index([workspaceId, userId, scope, status])
}

model CodeAnalysis {
  id                 String @id @default(cuid())
  workspaceId        String
  pullRequestId      String
  analysisVersion    String
  status             AnalysisStatus @default(PENDING)
  problem            String?
  summary            String?
  implementation     Json?
  technologies       String[]
  category           String?
  impactDescription  String?
  impactVerified     Boolean @default(false)
  impactMetric       String?
  resumeBullet       String?
  confidence         Float?
  model              String?
  promptVersion      String?
  schemaVersion      String?
  analyzedAt         DateTime?
  errorCode          String?
  createdAt          DateTime @default(now())
  updatedAt          DateTime @updatedAt

  pullRequest PullRequest @relation(fields: [pullRequestId], references: [id])
  evidence AnalysisEvidence[]

  @@unique([pullRequestId, analysisVersion])
  @@index([workspaceId, status])
}

model AnalysisEvidence {
  id             String @id @default(cuid())
  workspaceId    String
  codeAnalysisId String
  pullRequestFileId String
  filePath       String
  startLine      Int?
  endLine        Int?
  evidenceType   String
  explanation    String?
  createdAt      DateTime @default(now())

  analysis CodeAnalysis @relation(fields: [codeAnalysisId], references: [id])
  file PullRequestFile @relation(fields: [pullRequestFileId], references: [id])

  @@index([workspaceId, codeAnalysisId])
}

model Achievement {
  id               String @id @default(cuid())
  workspaceId      String
  companyId        String?
  title            String
  description      String
  category         String?
  technologies     String[]
  resumeBullet     String?
  status           AchievementStatus @default(SUGGESTED)
  confidence       Float?
  createdBy        String
  approvedByUserId String?
  approvedAt       DateTime?
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt

  evidence AchievementEvidence[]

  @@index([workspaceId, status])
  @@index([workspaceId, companyId])
}

model AchievementEvidence {
  id             String @id @default(cuid())
  workspaceId    String
  achievementId String
  pullRequestId  String
  relationship   String @default("SUPPORTING")
  createdAt      DateTime @default(now())

  achievement Achievement @relation(fields: [achievementId], references: [id])
  pullRequest PullRequest @relation(fields: [pullRequestId], references: [id])

  @@unique([achievementId, pullRequestId])
  @@index([workspaceId, pullRequestId])
}

model WorkSummary {
  id          String @id @default(cuid())
  workspaceId String
  companyId   String?
  periodType  SummaryPeriodType
  periodStart DateTime @db.Date
  periodEnd   DateTime @db.Date
  timezone    String
  content     Json
  status      String
  model       String?
  promptVersion String?
  generatedAt DateTime?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  @@index([workspaceId, periodType, periodStart])
}

model ResumeDocument {
  id          String @id @default(cuid())
  workspaceId String
  userId      String
  title       String
  content     Json
  targetRole  String?
  status      String @default("DRAFT")
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  bullets ResumeBullet[]
}

model ResumeBullet {
  id               String @id @default(cuid())
  workspaceId      String
  resumeDocumentId String
  companyId        String?
  achievementId    String?
  text             String
  sortOrder        Int
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt

  resumeDocument ResumeDocument @relation(fields: [resumeDocumentId], references: [id])

  @@index([workspaceId, resumeDocumentId, sortOrder])
}

model SyncJob {
  id              String @id @default(cuid())
  workspaceId     String
  githubAccountId String
  status          SyncStatus @default(QUEUED)
  syncType        SyncType
  progress        Json?
  startedAt       DateTime?
  completedAt     DateTime?
  lastErrorCode   String?
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  checkpoints SyncCheckpoint[]

  @@index([workspaceId, status, createdAt])
  @@index([githubAccountId, status])
}

model SyncCheckpoint {
  id              String @id @default(cuid())
  workspaceId     String
  syncJobId       String
  repositoryId    String
  resourceType    String
  cursor          String?
  page            Int?
  lastProcessedAt DateTime?
  updatedAt       DateTime @updatedAt

  syncJob SyncJob @relation(fields: [syncJobId], references: [id])

  @@unique([syncJobId, repositoryId, resourceType])
}

model WebhookEvent {
  id             String @id @default(cuid())
  deliveryId     String @unique
  eventName      String
  installationId BigInt?
  payloadHash    String
  receivedAt     DateTime @default(now())
  processedAt    DateTime?
  status         String
  errorCode      String?
}

model AuditLog {
  id          String @id @default(cuid())
  workspaceId String
  actorUserId String?
  action      String
  entityType  String
  entityId    String?
  metadata    Json?
  createdAt   DateTime @default(now())

  @@index([workspaceId, createdAt])
  @@index([workspaceId, entityType, entityId])
}
```

## 4. Important schema hardening before production

The skeleton above intentionally leaves some cross-tenant constraints to be completed. In production:

- Add composite relations/foreign keys or transaction-level validation ensuring that Company, GitHubAccount, Repository, PullRequest, Achievement, and evidence rows belong to the same workspace.
- Where Prisma cannot express the desired composite relation cleanly, add SQL constraints in migrations and test them.
- Ensure only one active OWNER remains in each workspace; use a transaction and, if needed, a database trigger/constraint strategy.
- Model canonical repositories separately from access paths if the same GitHub repository can be reached via multiple connected identities.
- Add `RepositoryAccess` and `GitHubInstallation` if the GitHub App installation model requires them.
- Add `AnalysisRun` to retain each attempt, token usage, cost, failure reason, and version.
- Add `PrivacySettings`, `UsageRecord`, `DailyActivity`, and optionally `PullRequestComment`.
- Consider partitioning `ActivityEvent` only after measuring volume.
- Add indexes for every common tenant-scoped filter and order.
- Avoid putting arrays/JSON where relational integrity or querying is important.
- Define retention/deletion behaviour for every table.

## 5. Date and activity semantics

Do not treat all dates as the same:

- PR opened: `createdAtGithub`
- PR updated: `updatedAtGithub`
- PR closed: `closedAtGithub`
- PR merged: `mergedAtGithub`
- Commit authored: `authoredAt`
- Commit committed: `committedAt`
- Review submitted: `submittedAt`
- Ingestion: local `createdAt`/`lastFetchedAt`

Activity aggregation uses event timestamps converted to the requested timezone. Store UTC instants; calculate local date boundaries using a timezone-aware library. Do not assume every local day is 24 hours because daylight-saving transitions exist.

## 6. Indexing guidance

At minimum:
- All workspace list queries: `(workspaceId, createdAt)` or relevant sort column.
- PR list: `(workspaceId, createdAtGithub)`, `(workspaceId, mergedAtGithub)`, `(repositoryId, state)`.
- Activity: `(workspaceId, eventAt)`, `(workspaceId, eventType, eventAt)`.
- Sync: `(workspaceId, status, createdAt)`, `(githubAccountId, status)`.
- Analysis: `(workspaceId, status)`, `(pullRequestId, analysisVersion)`.
- Achievement: `(workspaceId, status, companyId)`.
- Webhook delivery: unique `deliveryId`.

Use `EXPLAIN ANALYZE` on representative queries before adding complex indexes.

## 7. Data lifecycle

Define explicit policies for:
- GitHub account disconnect.
- Repository deselection.
- Workspace deletion.
- User deletion.
- Consent revocation.
- Code-analysis deletion.
- Webhook payload expiry.
- Audit-log retention.
- Generated document retention.
- Backups and deletion propagation.

Disconnecting an account should immediately stop new sync and analysis work. Whether imported metadata is retained or deleted must be a user-visible product policy, not an accidental side effect.
