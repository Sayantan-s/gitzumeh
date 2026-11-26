# DevTrack API Contracts

**Base path:** `/api/v1`  
**Authentication:** Better Auth session  
**Tenant context:** `/workspaces/:workspaceId/...`  
**Webhook:** `/webhooks/github`

This document defines the V1 REST surface. Exact Better Auth endpoints are controlled by the Better Auth version/configuration and should be published from the running application.

## 1. Conventions

### Headers

- `Content-Type: application/json`
- `Cookie`: Better Auth session cookie (browser clients)
- `Idempotency-Key`: recommended for job-creating POST requests
- `X-Request-Id`: optional client correlation ID; server validates/creates request ID

### Success envelope

```json
{
  "data": {},
  "meta": {
    "requestId": "req_123",
    "nextCursor": null,
    "hasMore": false
  }
}
```

### Error envelope

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request is invalid.",
    "details": {},
    "requestId": "req_123"
  }
}
```

### Pagination

`?limit=25&cursor=<opaque>`

Default 25; maximum 100 unless an endpoint documents a smaller cap.

### Date/time

- Timestamp: ISO 8601 UTC.
- Date: `YYYY-MM-DD`.
- Timezone: IANA name, e.g. `Asia/Kolkata`.
- Reject invalid timezone identifiers.

## 2. Authentication endpoints

Better Auth commonly exposes endpoints below `/api/auth`, but exact paths depend on installed version and enabled plugins. Do not implement duplicate NestJS auth endpoints.

| Method | Path (typical) | Purpose |
|---|---|---|
| POST | `/api/auth/sign-up/email` | Email/password signup |
| POST | `/api/auth/sign-in/email` | Sign in |
| POST | `/api/auth/sign-out` | Sign out |
| GET | `/api/auth/get-session` | Current session |
| POST | `/api/auth/forget-password` | Password reset request |
| POST | `/api/auth/reset-password` | Reset password |
| POST | `/api/auth/send-verification-email` | Send verification |
| GET | `/api/auth/verify-email` | Verify email |

Confirm the actual route set with the installed Better Auth configuration and expose it in API docs.

## 3. User and workspace

| Method | Endpoint | Access |
|---|---|---|
| GET | `/me` | Authenticated |
| PATCH | `/me` | Authenticated |
| GET | `/workspaces` | Authenticated |
| POST | `/workspaces` | Authenticated |
| GET | `/workspaces/:workspaceId` | Member |
| PATCH | `/workspaces/:workspaceId` | Owner/Admin |
| DELETE | `/workspaces/:workspaceId` | Owner |
| GET | `/workspaces/:workspaceId/members` | Member |
| POST | `/workspaces/:workspaceId/members/invitations` | Owner/Admin |
| PATCH | `/workspaces/:workspaceId/members/:membershipId` | Owner/Admin |
| DELETE | `/workspaces/:workspaceId/members/:membershipId` | Owner/Admin |
| POST | `/workspaces/:workspaceId/leave` | Member, subject to owner rule |

### `PATCH /me`

```json
{
  "displayName": "Developer",
  "timezone": "Asia/Kolkata"
}
```

## 4. Company and employment

| Method | Endpoint |
|---|---|
| GET | `/workspaces/:workspaceId/companies` |
| POST | `/workspaces/:workspaceId/companies` |
| GET | `/workspaces/:workspaceId/companies/:companyId` |
| PATCH | `/workspaces/:workspaceId/companies/:companyId` |
| DELETE | `/workspaces/:workspaceId/companies/:companyId` |
| GET | `/workspaces/:workspaceId/companies/:companyId/github-accounts` |
| POST | `/workspaces/:workspaceId/companies/:companyId/github-accounts` |
| DELETE | `/workspaces/:workspaceId/companies/:companyId/github-accounts/:mappingId` |
| GET | `/workspaces/:workspaceId/companies/:companyId/repositories` |
| POST | `/workspaces/:workspaceId/companies/:companyId/repositories` |
| DELETE | `/workspaces/:workspaceId/companies/:companyId/repositories/:mappingId` |

Create company:

```json
{
  "name": "Company A",
  "startDate": "2022-04-01",
  "endDate": null,
  "isCurrent": true
}
```

Map GitHub account:

```json
{
  "githubAccountId": "gha_123",
  "validFrom": "2022-04-01",
  "validTo": null
}
```

Company/account mapping does not automatically imply all repositories belong to that company. Repository mapping is separately configurable.

## 5. GitHub connection

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/github/connect` | Start authorization |
| GET | `/github/callback` | Complete callback |
| GET | `/workspaces/:workspaceId/github/accounts` | List identities |
| GET | `/workspaces/:workspaceId/github/accounts/:accountId` | Account details |
| POST | `/workspaces/:workspaceId/github/accounts/:accountId/validate` | Validate connection |
| DELETE | `/workspaces/:workspaceId/github/accounts/:accountId` | Disconnect |
| GET | `/workspaces/:workspaceId/github/accounts/:accountId/repositories` | List repositories |
| POST | `/workspaces/:workspaceId/github/accounts/:accountId/repositories/sync` | Refresh repository discovery |

OAuth callback is a browser redirect flow, not a JSON API. Validate one-time state and initiating session.

## 6. Repositories

| Method | Endpoint |
|---|---|
| GET | `/workspaces/:workspaceId/repositories` |
| GET | `/workspaces/:workspaceId/repositories/:repositoryId` |
| PATCH | `/workspaces/:workspaceId/repositories/:repositoryId` |
| POST | `/workspaces/:workspaceId/repositories/:repositoryId/sync` |
| GET | `/workspaces/:workspaceId/repositories/:repositoryId/sync-status` |
| GET | `/workspaces/:workspaceId/repositories/:repositoryId/pull-requests` |

Repository update:

```json
{
  "isSelected": true,
  "aiAnalysisEnabled": false
}
```

Only explicitly allowed fields may be updated. Repository selection and AI eligibility are separate controls.

## 7. Sync

| Method | Endpoint |
|---|---|
| POST | `/workspaces/:workspaceId/github/accounts/:accountId/sync` |
| GET | `/workspaces/:workspaceId/sync-jobs` |
| GET | `/workspaces/:workspaceId/sync-jobs/:jobId` |
| POST | `/workspaces/:workspaceId/sync-jobs/:jobId/retry` |
| POST | `/workspaces/:workspaceId/sync-jobs/:jobId/cancel` |
| GET | `/workspaces/:workspaceId/github/accounts/:accountId/sync-status` |

Start sync:

```json
{
  "syncType": "INITIAL",
  "repositoryIds": ["repo_1", "repo_2"]
}
```

Response: `202 Accepted`

```json
{
  "data": {
    "syncJobId": "sync_123",
    "status": "QUEUED"
  }
}
```

Progress response should include stage, timestamps, repository/PR/commit/file/review counters, failures, warnings, and last checkpoint.

## 8. Pull requests

| Method | Endpoint |
|---|---|
| GET | `/workspaces/:workspaceId/pull-requests` |
| GET | `/workspaces/:workspaceId/pull-requests/:pullRequestId` |
| GET | `/workspaces/:workspaceId/pull-requests/:pullRequestId/commits` |
| GET | `/workspaces/:workspaceId/pull-requests/:pullRequestId/files` |
| GET | `/workspaces/:workspaceId/pull-requests/:pullRequestId/reviews` |
| GET | `/workspaces/:workspaceId/pull-requests/:pullRequestId/comments` |
| GET | `/workspaces/:workspaceId/pull-requests/:pullRequestId/analysis` |
| POST | `/workspaces/:workspaceId/pull-requests/:pullRequestId/analyze` |
| POST | `/workspaces/:workspaceId/pull-requests/:pullRequestId/reanalyze` |

List filters:
`companyId`, `repositoryId`, `githubAccountId`, `state`, `isMerged`, `author`, `category`, `from`, `to`, `search`, `cursor`, `limit`, `sortBy`, `sortOrder`.

Queue analysis:

```json
{
  "analysisMode": "DIFF_AND_METADATA",
  "force": false
}
```

Response: `202 Accepted` with `analysisId` or `jobId` and status.

## 9. Activity

| Method | Endpoint |
|---|---|
| GET | `/workspaces/:workspaceId/activity/heatmap` |
| GET | `/workspaces/:workspaceId/activity/daily/:date` |
| GET | `/workspaces/:workspaceId/activity/timeline` |
| GET | `/workspaces/:workspaceId/activity/weekly` |
| GET | `/workspaces/:workspaceId/activity/monthly` |
| GET | `/workspaces/:workspaceId/activity/quarterly` |
| GET | `/workspaces/:workspaceId/activity/yearly` |

Heatmap example:

`GET /workspaces/ws_1/activity/heatmap?year=2026&timezone=Asia/Kolkata&companyId=co_1`

```json
{
  "data": {
    "year": 2026,
    "timezone": "Asia/Kolkata",
    "days": [
      {
        "date": "2026-01-01",
        "commits": 2,
        "prsOpened": 1,
        "prsMerged": 0,
        "reviews": 1,
        "issuesClosed": 0,
        "eventCount": 4,
        "activityScore": 3,
        "dataStatus": "COMPLETE"
      }
    ]
  }
}
```

The activity score is a visualization metric, not a productivity score. Document and version its formula.

## 10. Consent and privacy

| Method | Endpoint |
|---|---|
| GET | `/workspaces/:workspaceId/consents` |
| GET | `/workspaces/:workspaceId/consents/policy` |
| POST | `/workspaces/:workspaceId/consents` |
| POST | `/workspaces/:workspaceId/consents/:consentId/revoke` |
| GET | `/workspaces/:workspaceId/privacy/settings` |
| PATCH | `/workspaces/:workspaceId/privacy/settings` |
| POST | `/workspaces/:workspaceId/privacy/data-export` |
| POST | `/workspaces/:workspaceId/privacy/deletion-requests` |
| GET | `/workspaces/:workspaceId/privacy/deletion-requests/:requestId` |

Grant consent:

```json
{
  "scope": "PR_DIFF_ANALYSIS",
  "policyVersion": "2026-01"
}
```

Consent must be explicit, scope-specific, versioned, and revocable.

## 11. Analysis

| Method | Endpoint |
|---|---|
| GET | `/workspaces/:workspaceId/analyses` |
| GET | `/workspaces/:workspaceId/analyses/:analysisId` |
| GET | `/workspaces/:workspaceId/analyses/:analysisId/status` |

Analysis returns problem, summary, implementation, technologies, category, impact, resume bullet, confidence, evidence, and model/prompt/schema versions.

## 12. Achievements

| Method | Endpoint |
|---|---|
| GET | `/workspaces/:workspaceId/achievements` |
| POST | `/workspaces/:workspaceId/achievements` |
| GET | `/workspaces/:workspaceId/achievements/:achievementId` |
| PATCH | `/workspaces/:workspaceId/achievements/:achievementId` |
| POST | `/workspaces/:workspaceId/achievements/:achievementId/approve` |
| POST | `/workspaces/:workspaceId/achievements/:achievementId/reject` |
| POST | `/workspaces/:workspaceId/achievements/:achievementId/merge` |
| POST | `/workspaces/:workspaceId/achievements/:achievementId/split` |
| PUT | `/workspaces/:workspaceId/achievements/:achievementId/evidence` |

Achievement grouping is a proposal. User approval/editing is required before treating it as a confirmed achievement.

## 13. Journal

| Method | Endpoint |
|---|---|
| GET | `/workspaces/:workspaceId/journal` |
| POST | `/workspaces/:workspaceId/journal/generate` |
| GET | `/workspaces/:workspaceId/journal/:summaryId` |
| POST | `/workspaces/:workspaceId/journal/:summaryId/regenerate` |

Generate request:

```json
{
  "periodType": "MONTHLY",
  "periodStart": "2026-01-01",
  "periodEnd": "2026-01-31",
  "timezone": "Asia/Kolkata",
  "companyId": "co_1"
}
```

Return `202 Accepted`; generation is asynchronous.

## 14. Resume

| Method | Endpoint |
|---|---|
| POST | `/workspaces/:workspaceId/resumes/generate` |
| GET | `/workspaces/:workspaceId/resumes` |
| GET | `/workspaces/:workspaceId/resumes/:resumeId` |
| PATCH | `/workspaces/:workspaceId/resumes/:resumeId` |
| DELETE | `/workspaces/:workspaceId/resumes/:resumeId` |
| POST | `/workspaces/:workspaceId/resumes/:resumeId/regenerate` |
| POST | `/workspaces/:workspaceId/resumes/:resumeId/export` |

Generate request:

```json
{
  "targetRole": "Senior Frontend Engineer",
  "companyIds": ["co_1"],
  "achievementIds": ["ach_1", "ach_2"],
  "format": "MARKDOWN"
}
```

Resume bullets must retain evidence references and must not invent metrics or responsibility.

## 15. Usage and audit

| Method | Endpoint |
|---|---|
| GET | `/workspaces/:workspaceId/usage` |
| GET | `/workspaces/:workspaceId/audit-logs` |

Limit audit-log visibility to appropriate roles. Do not expose internal security details to ordinary members.

## 16. Webhook

`POST /webhooks/github`

- Public route, no Better Auth session.
- Verify GitHub HMAC signature.
- Deduplicate by delivery ID.
- Persist/enqueue quickly.
- Return promptly; processing occurs asynchronously.

## 16a. Additions made during implementation

| Method | Endpoint | Why |
|---|---|---|
| POST | `/invitations/accept` | Accept a workspace invitation (`{ token }`); the invitee must be signed in with the invited email |
| PATCH | `/workspaces/:workspaceId/journal/:summaryId` | Save a user edit; regeneration never overwrites it |
| GET | `/workspaces/:workspaceId/privacy/data-exports/:requestId` | Fetch a requested export (requester only) |

Notes: deletion requests take `{ "scope": "WORKSPACE_DATA" | "ANALYSES" }` or `{ "scope": "GITHUB_ACCOUNT", "githubAccountId": "…" }`. `POST …/resumes/:id/export` supports `MARKDOWN`; `PDF` answers `VALIDATION_ERROR` until implemented. Review comments are not ingested in V1, so `…/comments` answers `{ enabled: false, comments: [] }`. Error codes also include `RATE_LIMITED` (429 from the throttler) and the idempotency package's `IDEMPOTENCY_KEY_*` codes.

## 17. Error codes

Suggested stable codes:
- `AUTH_REQUIRED`
- `ACCESS_DENIED`
- `WORKSPACE_NOT_FOUND`
- `RESOURCE_NOT_FOUND`
- `VALIDATION_ERROR`
- `CONFLICT`
- `INVALID_STATE_TRANSITION`
- `GITHUB_REAUTH_REQUIRED`
- `GITHUB_PERMISSION_DENIED`
- `GITHUB_RATE_LIMITED`
- `SYNC_ALREADY_RUNNING`
- `CONSENT_REQUIRED`
- `REPOSITORY_AI_DISABLED`
- `ANALYSIS_IN_PROGRESS`
- `USAGE_LIMIT_EXCEEDED`
- `DEPENDENCY_UNAVAILABLE`
- `INTERNAL_ERROR`

Do not leak whether a cross-tenant resource exists.
