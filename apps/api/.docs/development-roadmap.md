# DevTrack Backend Development Roadmap

## 1. Delivery strategy

Build a modular monolith with NestJS API and a separate BullMQ worker process. Deliver the backend in vertical slices so every phase leaves a working, testable system.

Priority:
- **P0:** Required for a secure usable V1.
- **P1:** Core product differentiation after ingestion and analysis are reliable.
- **P2:** Enhancements and scale.

Story points are indicative only and should be recalibrated by the implementation team.

## 2. Phase 0 — Repository and local development (P0)

- [ ] Initialize pnpm workspace and Turborepo (if monorepo is used).
- [ ] Create NestJS API application.
- [ ] Create worker application.
- [ ] Add shared TypeScript, lint, format, and test configuration.
- [ ] Add Docker Compose for PostgreSQL and Redis.
- [ ] Add `.env.example` and environment validation.
- [ ] Add structured logging and request IDs.
- [ ] Add `/health/live` and `/health/ready`.
- [ ] Set up CI for lint, typecheck, tests, and build.

**Acceptance:** A developer can clone the repository, start dependencies, run migrations, and launch API and worker locally.

## 3. Phase 1 — Better Auth and tenancy (P0)

- [ ] Install and configure Better Auth with PostgreSQL/Prisma adapter.
- [ ] Mount Better Auth handler in NestJS.
- [ ] Verify server-side session resolution.
- [ ] Add user profile/timezone.
- [ ] Add Workspace and Membership models.
- [ ] Create personal workspace on onboarding.
- [ ] Add workspace membership guard.
- [ ] Add role/permission guard.
- [ ] Add tenant-scoped data access conventions.
- [ ] Add cross-tenant authorization tests.
- [ ] Add workspace CRUD and membership APIs.

**Acceptance:** Authenticated users can create/access their own workspace; another user's workspace and records are inaccessible even when IDs are guessed.

## 4. Phase 2 — GitHub connection (P0)

- [ ] Register GitHub App and configure development/staging installations.
- [ ] Implement secure OAuth/user authorization flow.
- [ ] Implement one-time state and callback binding.
- [ ] Store GitHub numeric user ID and encrypted credentials.
- [ ] Support multiple GitHub identities per workspace.
- [ ] Add reauthorization and disconnect.
- [ ] Discover repositories.
- [ ] Add repository selection.
- [ ] Add company and employment CRUD.
- [ ] Add GitHub-account/company mapping.
- [ ] Add repository/company mapping.
- [ ] Add audit records for connect/disconnect/selection.

**Acceptance:** A DevTrack user can connect two distinct GitHub identities, see their repositories, and map identities/repositories to separate employment periods.

## 5. Phase 3 — Sync infrastructure and historical ingestion (P0)

- [ ] Configure Redis and BullMQ.
- [ ] Add queue module and worker bootstrap.
- [ ] Add SyncJob and SyncCheckpoint.
- [ ] Implement repository discovery sync.
- [ ] Implement PR pagination for open/closed/merged PRs.
- [ ] Implement PR detail upsert.
- [ ] Implement commit ingestion.
- [ ] Implement changed-file ingestion.
- [ ] Implement review ingestion.
- [ ] Implement webhook signature verification and deduplication.
- [ ] Implement webhook-triggered refresh.
- [ ] Implement GitHub rate-limit coordination.
- [ ] Implement retry/backoff and dead-letter handling.
- [ ] Implement cancellation and account-disconnect checks.
- [ ] Add sync progress/status APIs.
- [ ] Add periodic reconciliation.

**Acceptance:** Initial sync is resumable after worker restart, duplicate deliveries do not duplicate records, and partial/inaccessible data is represented honestly.

## 6. Phase 4 — Activity and heatmap data (P0)

- [ ] Normalize PR opened/merged/closed events.
- [ ] Normalize commit and review events.
- [ ] Define event deduplication keys.
- [ ] Implement timezone-aware aggregation.
- [ ] Add heatmap endpoint.
- [ ] Add daily detail endpoint.
- [ ] Add timeline endpoint.
- [ ] Add weekly/monthly/quarterly/yearly read APIs.
- [ ] Add company/repository/account filters.
- [ ] Distinguish no activity from incomplete sync.

**Acceptance:** API returns stable day-level counts and drilldown events for selected timezone and filters.

## 7. Phase 5 — Consent and AI PR analysis (P0)

- [ ] Define and publish consent policy/version.
- [ ] Implement consent grant/revoke APIs.
- [ ] Add repository AI settings and metadata-only mode.
- [ ] Implement file filtering.
- [ ] Implement secret detection/redaction.
- [ ] Implement bounded diff context construction.
- [ ] Add AI provider abstraction.
- [ ] Add PR analysis prompt and structured schema.
- [ ] Validate output and evidence paths.
- [ ] Add analysis worker and status APIs.
- [ ] Track token usage and estimated cost.
- [ ] Add retries and analysis versioning.
- [ ] Add deletion/revocation behaviour for derived analysis.

**Acceptance:** No code is sent to an AI provider without active consent; results are schema-validated and linked to actual PR files.

## 8. Phase 6 — Achievement intelligence (P1)

- [ ] Implement PR categorization.
- [ ] Implement similarity signals (files, modules, descriptions, issue references, timing).
- [ ] Generate candidate achievement groups.
- [ ] Add evidence links.
- [ ] Add user merge/split/edit/approve/reject operations.
- [ ] Validate company assignment.
- [ ] Prevent duplicate or contradictory groups.

**Acceptance:** Related PRs can be proposed as one achievement, but user edits and approval are respected.

## 9. Phase 7 — Work journal (P1)

- [ ] Implement daily summary generation.
- [ ] Implement weekly summary generation.
- [ ] Implement monthly summary generation.
- [ ] Implement quarterly/yearly aggregation.
- [ ] Add regeneration/version tracking.
- [ ] Mark summaries stale when source data changes.
- [ ] Preserve user-edited content where applicable.

**Acceptance:** Period summaries are reproducible from normalized activity, analysis, and approved achievements.

## 10. Phase 8 — Resume engine (P1)

- [ ] Generate resume bullets from approved achievements.
- [ ] Support target-role context.
- [ ] Add editable resume document and bullet records.
- [ ] Keep evidence linkage.
- [ ] Add Markdown export.
- [ ] Add PDF export if required.
- [ ] Add job-description matching as a separate feature with explicit accuracy limits.

**Acceptance:** Resume bullets are editable, company-scoped, evidence-backed, and do not invent metrics or ownership.

## 11. Phase 9 — Production hardening (P0 before public launch)

- [ ] Complete tenant isolation review.
- [ ] Complete security review and threat model.
- [ ] Add rate limits and abuse protection.
- [ ] Add database backup/restore test.
- [ ] Add deletion/export workflows.
- [ ] Add queue recovery and stuck-job monitoring.
- [ ] Add AI usage limits.
- [ ] Add API and worker dashboards/alerts.
- [ ] Add load tests for sync and list endpoints.
- [ ] Add dependency/container scanning.
- [ ] Verify GitHub App permission and webhook configuration.
- [ ] Verify Better Auth production cookie/origin configuration.
- [ ] Review AI provider data processing and retention settings.

## 12. Suggested first sprint

1. Monorepo/workspace setup.
2. NestJS API bootstrap.
3. PostgreSQL + Prisma.
4. Better Auth integration.
5. User profile + Workspace + Membership schema.
6. Session guard.
7. Workspace membership guard.
8. Workspace create/list APIs.
9. Docker Compose for PostgreSQL and Redis.
10. CI lint/typecheck/test/build.

Do not start GitHub ingestion until auth and tenant isolation tests pass.

## 13. Definition of done

A backend ticket is done only when:
- Input/output contract is documented.
- Authorization and tenant scoping are implemented.
- Validation and error handling are present.
- Unit/integration tests cover normal and failure paths.
- Logs are structured and redacted.
- OpenAPI docs are updated.
- Database migration is reviewed.
- Background work is idempotent and observable.
- Privacy/consent requirements are met where relevant.
