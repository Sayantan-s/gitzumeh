# DevTrack Privacy and Security Requirements

## 1. Security objectives

DevTrack processes identity data, private repository metadata, code snippets, GitHub credentials, employment context, and AI-generated summaries. The backend must protect confidentiality, integrity, tenant boundaries, and user control over data processing.

## 2. Authentication security

- Use Better Auth as the sole authentication/session authority.
- Enforce HTTPS in production.
- Use Secure, HttpOnly, SameSite cookies.
- Configure trusted origins and CORS allowlists.
- Apply CSRF protection appropriate to the cookie/session deployment.
- Rate-limit sign-in, sign-up, verification, reset, and sensitive account actions.
- Require email verification if the selected product policy needs it.
- Apply session expiry and revocation policy.
- Do not store session tokens in local storage.
- Do not log cookies, credentials, or authorization headers.

## 3. Authorization and tenant isolation

- Every workspace route verifies active membership.
- Every mutation checks the required role.
- Every resource lookup is tenant-scoped.
- Validate all parent-child relationships for workspace consistency.
- Do not rely on obscurity of IDs.
- Workers re-check workspace/resource access before processing.
- Webhooks use signature authentication and installation mapping.
- Add automated cross-tenant access tests for every module.
- Consider PostgreSQL RLS as defence in depth.

## 4. GitHub credential protection

- Encrypt tokens using KMS/envelope encryption.
- Store key version/metadata for rotation.
- Decrypt just in time in worker memory.
- Never put tokens in queue payloads, URLs, logs, traces, or error reports.
- Restrict access to encryption/decryption roles.
- Rotate secrets and support credential revocation.
- Delete credentials when disconnected, subject to a minimal audit record.
- Request only read permissions required for enabled functionality.

## 5. Code and AI privacy

- Code analysis is explicitly opt-in.
- Consent is versioned and scope-specific.
- Provide metadata-only mode.
- Support repository-level AI exclusions.
- Minimize code snippets and surrounding context.
- Exclude generated/binary/noise files.
- Redact credentials and secrets before provider submission.
- Enforce size/token budgets.
- Do not persist full prompts or diffs by default.
- Document the AI provider, processing purpose, retention settings, and applicable contractual/data controls.
- Do not assume API usage automatically means zero data retention.
- Re-check consent immediately before every provider submission.
- Revocation blocks future processing and triggers the defined derived-data policy.

## 6. Prompt injection and untrusted data

GitHub content is untrusted. PR descriptions, commit messages, source comments, docs, and review comments may contain malicious instructions.

- Keep system instructions separate from repository content.
- Delimit untrusted content.
- Tell the model to ignore instructions embedded in supplied content.
- Do not give the model tools or credentials that can execute arbitrary actions.
- Validate structured output.
- Validate evidence against database records.
- Treat AI output as untrusted until validated.
- Never execute generated code or SQL.

## 7. Webhook security

- Verify GitHub `X-Hub-Signature-256`.
- Use constant-time signature comparison.
- Validate delivery IDs and deduplicate.
- Enforce payload size and content-type limits.
- Do not trust webhook body as canonical state; fetch authoritative resource data.
- Store only required payload fields or a short-lived encrypted payload.
- Apply request rate limits and monitoring.

## 8. API security

- Validate and normalize all input.
- Use parameterized database access through Prisma.
- Avoid mass assignment; explicitly map allowed fields.
- Apply pagination and query limits.
- Rate-limit expensive endpoints.
- Use idempotency keys for job creation.
- Return sanitized errors.
- Prevent SSRF if any URL fetching feature is later introduced.
- Set secure response headers.
- Maintain dependency and container vulnerability scanning.

## 9. Data classification

| Class | Examples | Handling |
|---|---|---|
| Secrets | GitHub tokens, encryption keys | Encrypted, tightly restricted, never logged |
| Sensitive code | Private diffs/snippets | Minimized, consent-gated, short-lived |
| Personal data | Email, profile, employment history | Access-controlled, retention/deletion policy |
| Product data | PR metadata, activity, achievements | Workspace-scoped |
| Operational data | Request IDs, job status | Redacted logs and controlled retention |

## 10. Audit logging

Audit at least:
- GitHub identity connected/disconnected/reauthorized.
- Repository selected/deselected.
- Consent granted/revoked.
- Data export/deletion requested/completed.
- Workspace membership/role changes.
- Achievement approved/rejected.
- Workspace settings changed.

Audit records must not contain secrets or source code. Restrict modification/deletion of security audit records.

## 11. Data retention and deletion

Define and document retention for:
- OAuth credentials.
- Imported PR metadata.
- Patches/snippets, if stored.
- AI analysis outputs.
- Generated summaries and resumes.
- Webhook payloads.
- Logs and traces.
- Audit events.
- Backups.

Deletion workflow:
1. Authenticate and authorize request.
2. Create deletion request and audit record.
3. Stop new sync/AI work.
4. Cancel queued jobs where possible.
5. Delete or anonymize relevant records according to policy.
6. Remove stored patch objects and generated artifacts.
7. Propagate deletion to downstream systems where contractually/technically supported.
8. Mark request complete and report any backup expiry limitations.

## 12. Operational security

- Separate secrets per environment.
- Use secret manager, not committed `.env` files.
- Restrict production database and Redis network access.
- Require TLS for managed services where available.
- Back up PostgreSQL and test restore.
- Apply least-privilege service roles.
- Monitor unusual auth failures and token errors.
- Patch dependencies and runtime regularly.
- Conduct security review before public launch.

## 13. Minimum security release gates

- Cross-workspace access tests pass.
- GitHub webhook signature tests pass.
- Tokens are encrypted and absent from logs.
- Consent checks happen in worker immediately before provider calls.
- Secret redaction tests pass.
- Data deletion workflow is tested.
- API rate limits are enabled.
- Production secrets are managed outside source control.
