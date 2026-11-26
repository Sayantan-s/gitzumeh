# DevTrack AI Development Guidelines

## 1. Purpose

These guidelines govern how AI coding assistants and developers should implement DevTrack. They are intended to keep the codebase consistent, secure, modular, and aligned with the product requirements.

## 2. Non-negotiable architecture

- Backend framework: NestJS + TypeScript.
- Authentication: Better Auth. Do not build a parallel auth/session system.
- Database: PostgreSQL + Prisma.
- Queue: Redis + BullMQ.
- GitHub: GitHub App/Octokit, read-only V1.
- API prefix: `/api/v1`.
- Webhook: `/webhooks/github`.
- Architecture: modular monolith with separate API and worker processes.
- Multi-tenancy: workspace-scoped authorization on every domain operation.

Do not introduce microservices, extra databases, or new infrastructure without an explicit technical decision.

## 3. Before implementing a feature

1. Read the relevant document under `docs/`.
2. Identify the owning NestJS module.
3. Identify the data model and migration impact.
4. Define request/response contracts.
5. Identify authorization roles and workspace scope.
6. Identify whether work is synchronous or queued.
7. Identify privacy, consent, and retention implications.
8. Add tests before considering the feature complete.

If a requirement conflicts with the docs, call out the conflict and propose an ADR rather than silently changing architecture.

## 4. NestJS conventions

- Controllers handle HTTP transport only.
- Services/application use cases own business logic.
- Use modules to enforce clear boundaries.
- Keep DTOs/contracts explicit.
- Use guards for authentication, workspace membership, and role checks.
- Use interceptors only for cross-cutting concerns.
- Use exception filters for consistent errors.
- Avoid circular module dependencies.
- Do not inject Prisma directly into every controller.
- Prefer typed repository/data-access services for domain queries.
- Avoid generic “utils” dumping grounds.

Suggested feature structure:

```text
companies/
  companies.module.ts
  companies.controller.ts
  companies.service.ts
  dto/
    create-company.dto.ts
    update-company.dto.ts
  repositories/
    companies.repository.ts
  policies/
    companies.policy.ts
  companies.service.spec.ts
```

## 5. Better Auth rules

- Better Auth is the source of truth for users and sessions.
- Resolve sessions using supported server-side Better Auth APIs.
- Never trust a user ID from request body/header as the caller identity.
- Do not manually parse/accept unsigned session tokens.
- Do not duplicate sign-in/sign-up/password endpoints in NestJS.
- Verify the installed adapter's schema and endpoint contract.
- Keep cookie, CORS, CSRF, trusted-origin, and session configuration explicit.
- Add integration tests for expired, missing, and invalid sessions.

## 6. Tenant-safety rules

For every workspace-scoped operation:
- Require `workspaceId`.
- Resolve authenticated user from Better Auth.
- Verify active membership.
- Check role for mutations.
- Scope every database query by workspace.
- Validate that referenced parent/child records belong to the same workspace.
- Add tests using two workspaces and intentionally mixed IDs.

Never write:

```ts
// Unsafe: lookup not scoped to tenant
const pr = await prisma.pullRequest.findUnique({
  where: { id: pullRequestId }
});
```

Prefer a tenant-scoped query:

```ts
const pr = await prisma.pullRequest.findFirst({
  where: {
    id: pullRequestId,
    workspaceId
  }
});

if (!pr) throw new NotFoundException();
```

For related records, validate the full relation chain and add database constraints where possible.

## 7. Prisma and database rules

- Migrations are committed and reviewed.
- Never use `db push` as a production migration strategy.
- Add indexes for common workspace-scoped filters.
- Use transactions for multi-record state transitions.
- Use upsert/unique constraints for idempotent ingestion.
- Do not store secrets in plaintext.
- Do not store full code patches by default.
- Use UTC timestamps and timezone-aware aggregation.
- Avoid unbounded JSON blobs for core queryable data.
- Do not delete source records casually if they are evidence for generated content.

## 8. Queue and worker rules

- API requests enqueue expensive work and return `202`.
- Queue payloads contain IDs and minimal metadata, never credentials or large source blobs.
- Every job includes workspace context.
- Workers re-check resource access, account status, repository selection, and consent.
- Every processor is idempotent.
- Use bounded concurrency and per-account rate limits.
- Retry only transient failures.
- Use exponential backoff with jitter.
- Persist durable job/checkpoint state in PostgreSQL.
- Support cancellation and account disconnect.
- Log job IDs and correlation IDs, never tokens or raw source.

## 9. GitHub integration rules

- Use numeric GitHub IDs as stable identifiers.
- Do not key identities by login.
- Distinguish PR author from commit authors and reviewers.
- Verify webhook HMAC signatures.
- Deduplicate by delivery ID.
- Fetch authoritative resource state after webhook notification.
- Respect rate limits and pagination.
- Treat missing/truncated patches as an explicit state.
- V1 has no GitHub write operations.

## 10. AI implementation rules

- No provider submission without active, scope-appropriate consent.
- Check consent immediately before every provider call.
- Respect repository AI opt-out.
- Minimize snippets and redact secrets.
- Treat GitHub content as untrusted prompt data.
- Use structured output and schema validation.
- Validate evidence paths against the PR file list.
- Distinguish verified impact from inferred impact.
- Never invent metrics, ownership, leadership, or business outcomes.
- Store provider/model/prompt/schema versions and token usage.
- Avoid persisting full prompts and source code by default.
- Use a provider abstraction; do not couple domain modules directly to one SDK.

## 11. API contract rules

- All application routes under `/api/v1`.
- Use consistent response/error envelopes.
- Use cursor pagination for collections.
- Validate date/timezone input.
- Use stable error codes.
- Use `202 Accepted` for queued operations.
- Document filters, sorting, permissions, and state transitions.
- Do not expose internal stack traces or provider details.
- Add OpenAPI decorators/contracts alongside implementation.

## 12. Testing requirements

Minimum test categories:
- Unit tests for business logic.
- Integration tests for Prisma repositories.
- API tests with Supertest.
- Better Auth session integration tests.
- Cross-tenant authorization tests.
- GitHub webhook signature/deduplication tests.
- Sync retry/checkpoint/idempotency tests.
- Consent and AI privacy-guard tests.
- AI schema/evidence validation tests.
- Worker restart/recovery tests.

Use fixtures with multiple workspaces, multiple GitHub identities, and mixed authorship.

## 13. Code quality

- Enable TypeScript strict mode.
- Avoid `any`; use explicit unknown parsing at external boundaries.
- Keep functions small and focused.
- Prefer explicit enums/unions for states.
- Do not suppress compiler/linter errors without explanation.
- Do not add dependencies for trivial functionality.
- Keep secrets in environment/secret manager, never in source control.
- Update `.env.example` when adding configuration.
- Update docs when changing a contract or architecture decision.

## 14. AI coding assistant workflow

When asked to implement a ticket:
1. Inspect existing code and docs before editing.
2. Summarize the intended files/changes briefly.
3. Implement the smallest complete vertical slice.
4. Add/update migrations if needed.
5. Add tests.
6. Run formatting, lint, typecheck, tests, and build where available.
7. Report what was changed and any commands not run.
8. Explicitly call out assumptions, incomplete work, and follow-up risks.

Do not claim tests passed unless they were actually run. Do not replace real integration with a mock and describe it as production-ready.

## 15. Pull request checklist

- [ ] Correct NestJS module boundary.
- [ ] Better Auth identity used correctly.
- [ ] Workspace and role authorization checked.
- [ ] Cross-workspace relations prevented.
- [ ] Input validated.
- [ ] Error contract followed.
- [ ] Migration and indexes reviewed.
- [ ] Queue jobs idempotent if applicable.
- [ ] Secrets/source code not logged.
- [ ] Consent checked if AI is involved.
- [ ] Tests cover success and failure.
- [ ] OpenAPI/docs updated.
- [ ] No unsupported impact or ownership claims.
