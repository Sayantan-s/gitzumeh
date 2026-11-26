# DevTrack Backend Architecture

**Version:** 1.0  
**Stack:** NestJS, Better Auth, PostgreSQL, Prisma, Redis, BullMQ, Octokit  
**Architecture style:** Modular monolith with independently deployed API and worker processes

## 1. Purpose and scope

This document describes the backend architecture for DevTrack. DevTrack connects multiple GitHub identities to a DevTrack user/workspace, imports accessible GitHub history, analyzes pull requests and code changes with explicit consent, groups related work into achievements, and generates evidence-backed work journals and resume content.

V1 supports GitHub only. It does not write to GitHub. It must not claim access to historical records that GitHub no longer exposes or that the authorized identity cannot access.

## 2. Architecture decisions

| Area | Decision |
|---|---|
| Backend framework | NestJS + TypeScript |
| Authentication | Better Auth |
| Database | PostgreSQL |
| ORM | Prisma |
| Queue | BullMQ over Redis |
| GitHub client | Octokit |
| AI | Provider abstraction (`AiProvider`); Google Gemini implementation via `@google/genai` (ADR-001) |
| API style | REST, versioned under `/api/v1` |
| Deployment | API and worker processes from one codebase |
| Initial architecture | Modular monolith, not microservices |

### Key principles

1. PostgreSQL is the durable source of truth. Redis/BullMQ is for scheduling and delivery.
2. Long-running work is asynchronous.
3. Every workspace-scoped operation is tenant-authorized.
4. Every AI-generated claim must be traceable to evidence or explicitly labelled as inference.
5. GitHub credentials and code snippets are sensitive data.
6. Webhook delivery and queue processing are at-least-once; handlers must be idempotent.
7. Avoid storing complete source files, diffs, prompts, or tokens unless there is a documented need and retention policy.

### ADR-001: Gemini instead of OpenAI (2026-11)

The provider abstraction is unchanged; the initial implementation uses the official Google Gen AI SDK (`@google/genai`) with JSON-schema structured output (`responseJsonSchema`) instead of the OpenAI SDK. Only `src/ai/gemini.provider.ts` imports the SDK. The consent policy names the provider, so changing providers requires a new consent policy version.

### ADR-002: single app, two entrypoints (2026-11)

The repository is a Yarn 1 + Turborepo monorepo. API and worker share `apps/api` (`src/main.ts`, `src/worker.ts`) and one Prisma schema instead of separate `apps/worker` and `packages/*` workspaces. Split later if the worker needs its own release cadence.

## 3. Logical system

```text
Web / Client
    |
    v
NestJS API
    |-- Better Auth session resolution
    |-- Workspace membership + role authorization
    |-- Domain modules
    |
    +---- PostgreSQL (Prisma)
    |
    +---- Redis / BullMQ
               |
               +-- GitHub sync workers
               +-- PR analysis workers
               +-- Achievement workers
               +-- Journal workers
               +-- Resume workers
    |
    +---- GitHub App / Octokit
    |
    +---- AI provider
```

## 4. Deployable processes

### API process

Responsibilities:
- Serve REST APIs and Better Auth handler.
- Authenticate users and authorize workspace access.
- Validate requests and responses.
- Persist domain changes.
- Enqueue background jobs.
- Receive GitHub webhooks and enqueue processing.
- Expose health and readiness endpoints.

The API must not synchronously perform a full historical sync, large diff analysis, or report generation.

### Worker process

Responsibilities:
- Consume BullMQ jobs.
- Fetch GitHub resources.
- Normalize and persist events.
- Prepare privacy-filtered AI context.
- Run AI analysis and validate structured output.
- Recompute achievements and summaries.
- Retry transient failures and report permanent failures.

### Scheduler

Can initially run within the worker deployment, with a single active scheduler/leader. Responsibilities include:
- Incremental reconciliation for connected accounts.
- Retry/recovery of stuck jobs.
- Retention and cleanup tasks.
- Periodic aggregate regeneration.

## 5. NestJS module boundaries

```text
src/
  app.module.ts
  main.ts
  common/
    auth/
    guards/
    decorators/
    filters/
    interceptors/
    pipes/
    pagination/
  auth/
  users/
  workspaces/
  memberships/
  companies/
  github/
  repositories/
  sync/
  pull-requests/
  activity/
  consent/
  code-analysis/
  achievements/
  journal/
  resume/
  usage/
  audit/
  health/
```

| Module | Owns |
|---|---|
| Auth | Better Auth configuration and session integration |
| Users | DevTrack profile and preferences |
| Workspaces | Workspace lifecycle |
| Memberships | Membership, invitations, roles |
| Companies | Employment records and account/repository mappings |
| GitHub | GitHub App authorization, credentials, webhook verification |
| Repositories | Repository metadata and selection |
| Sync | Sync orchestration, checkpoints, progress |
| PullRequests | PR, commit, file, review, comment records |
| Activity | Normalized events and period queries |
| Consent | AI processing consent and privacy preferences |
| CodeAnalysis | Analysis jobs and results |
| Achievements | PR grouping and user review |
| Journal | Period summaries |
| Resume | Resume documents and bullets |
| Usage | AI usage and quotas |
| Audit | Security and domain audit records |
| Health | Liveness/readiness |

Controllers should be thin. Domain logic belongs in application services. Database access should be encapsulated in repositories/data-access services rather than spread through controllers.

## 6. Recommended monorepo layout

```text
devtrack/
├── apps/
│   ├── api/
│   │   └── src/
│   └── worker/
│       └── src/
├── packages/
│   ├── database/
│   │   └── prisma/
│   ├── contracts/
│   ├── github-client/
│   ├── ai/
│   └── shared/
├── docs/
├── docker/
├── .env.example
├── package.json
├── pnpm-workspace.yaml
└── turbo.json
```

Use a single shared Prisma client package. Keep shared API contracts and enums in `packages/contracts`; do not import NestJS modules into the worker.

## 7. Request lifecycle

1. Request reaches NestJS.
2. Better Auth session is resolved from the supported cookie/header mechanism.
3. Auth guard attaches a trusted user identity to request context.
4. Workspace guard verifies active membership.
5. Role/permission guard checks the operation.
6. DTO/schema validation runs.
7. Controller invokes application service.
8. Service performs tenant-scoped database operations.
9. If expensive work is required, service persists a job record and enqueues a BullMQ job.
10. Response returns a resource or `202 Accepted` job reference.

Never use a client-supplied `userId` as the identity of the caller.

## 8. Multi-tenancy

All customer data is scoped to a `workspaceId`, either directly or through a parent relation with enforceable constraints.

- Resolve workspace from `/api/v1/workspaces/:workspaceId/...`.
- Validate membership on every request.
- Validate ownership of every referenced ID.
- Use composite uniqueness and foreign-key constraints to prevent cross-workspace links.
- Include workspace ID in every background job.
- Revalidate workspace, consent, and resource access inside workers.
- Return 404 for cross-tenant resource IDs where revealing existence would be unsafe.
- Consider PostgreSQL RLS as additional defence, not as a substitute for service-level authorization.

## 9. Better Auth integration

Better Auth is the authentication authority; NestJS owns application authorization.

- Configure Better Auth with PostgreSQL and its supported Prisma adapter.
- Use Better Auth's server-side session API to resolve sessions.
- Mount its handler under the configured auth base path (commonly `/api/auth`) using a NestJS-compatible catch-all integration.
- Do not implement a parallel password/session system.
- Do not trust decoded client data unless verified by Better Auth.
- Use secure, HttpOnly, SameSite cookies in production.
- Configure trusted origins, CORS, CSRF strategy, session lifetime, verification, and password-reset policy.
- Confirm exact endpoint paths and adapter compatibility against the installed Better Auth version; do not hard-code assumptions from an older release.

Better Auth user IDs should be referenced by application records. Keep Better Auth-managed tables separate from domain models unless the adapter explicitly requires otherwise.

## 10. API conventions

- Base path: `/api/v1`.
- Auth handler: configured Better Auth path, typically `/api/auth`.
- Webhook path: `/webhooks/github`.
- JSON request/response bodies.
- ISO 8601 timestamps in UTC; date-only fields as `YYYY-MM-DD`.
- IANA timezone names such as `Asia/Kolkata`.
- Opaque string IDs.
- Cursor pagination.
- Standard error shape defined in `api-contracts.md`.
- Use idempotency keys for job-creating endpoints.

## 11. Reliability

- BullMQ jobs are at-least-once; processors must be idempotent.
- Use stable job IDs where useful, but do not rely on queue dedupe as the only deduplication layer.
- Persist job state and checkpoints in PostgreSQL.
- Use exponential backoff with jitter.
- Distinguish retryable from permanent failures.
- Apply per-GitHub-account concurrency/rate-limit coordination.
- Support cancellation and disconnect handling.
- Maintain dead-letter/reviewable failed-job records.
- Add reconciliation jobs for webhook gaps.

## 12. Observability

Structured logs should include:
- `requestId`
- `workspaceId` where safe
- `userId` where safe
- `jobId`
- `githubAccountId`
- `repositoryId`
- `pullRequestId`
- operation name and duration

Never log:
- access tokens or cookies
- raw authorization headers
- full source code or patches
- unredacted prompts
- secrets or personal data not needed for diagnosis

Track API latency/error rate, queue lag, job duration, GitHub rate-limit state, sync throughput, AI token usage/cost, analysis failure rate, and webhook processing delay.

## 13. Environments and deployment

Environments:
- local
- test/CI
- staging
- production

Deploy API and worker independently. Use managed PostgreSQL and Redis in production. Run Prisma migrations as a controlled release step, not automatically on every API replica startup.

Suggested health endpoints:
- `GET /health/live`: process is alive.
- `GET /health/ready`: required dependencies are ready.
- Internal worker heartbeat/queue health: operational monitoring, not public user API.

## 14. Non-functional requirements

- Tenant isolation is a release blocker.
- All secrets encrypted at rest and never logged.
- All write endpoints validate inputs.
- Critical operations have audit records.
- Background work is recoverable after process restart.
- Sync and analysis operations expose status.
- API list endpoints are paginated.
- Database indexes cover tenant filters and common sort keys.
- Support deletion/export workflows.
- AI outputs are versioned and reproducible.
