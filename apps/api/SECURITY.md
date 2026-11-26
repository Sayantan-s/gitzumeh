# Security release gates

Mapping of privacy-and-security.md §13 gates to what enforces and proves them.

| Gate | Enforced by | Proven by |
|---|---|---|
| Cross-workspace access is denied | `WorkspaceAccessGuard` (404 for non-members), tenant-scoped repository queries, composite `(workspaceId, id)` foreign keys | `test/tenancy.e2e-spec.ts` |
| GitHub webhook signatures verified | `verifyGitHubSignature` (HMAC-SHA256 over raw bytes, constant time), delivery-id dedup | `src/webhooks/signature.spec.ts`, `test/webhooks.e2e-spec.ts` |
| Tokens encrypted and absent from logs/responses | `TokenCipher` (AES-256-GCM, versioned keys), log redaction list in `src/logging.ts`, response mappers | `src/crypto/token-cipher.spec.ts`, tenancy e2e "never exposes encrypted credentials" |
| Consent checked in the worker before provider calls | `PrAnalyzer.guard()` before every Gemini call; consent re-validated by id | `test/consent-analysis.e2e-spec.ts` (API side); guard is unit-scoped in `pr-analyzer.service.ts` |
| Secret redaction | `redactSecrets` (patterns + entropy), credential files excluded by `classifyFile` | `secret-redactor.spec.ts`, `file-filter.spec.ts`, `context-builder.spec.ts` |
| Data deletion workflow | `PrivacyService` + `PrivacyWorker` | Not covered by an automated test yet (manual verification required) |
| API rate limits enabled | `ThrottlerGuard` (Redis storage, per user/IP), Better Auth rate limits on auth routes | Not covered by an automated test yet |
| Production secrets outside source control | `.env` gitignored; env validated at boot | n/a |

Operational items that need people, not code (development-roadmap.md Phase 9): threat model and security review, backup/restore drill, load tests for sync and list endpoints, dependency/container scanning in CI, GitHub App permission review, production cookie/origin review, AI provider data-processing review (Gemini API terms; do not assume zero retention).
