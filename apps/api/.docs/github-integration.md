# DevTrack GitHub Integration

## 1. Goals

Connect multiple GitHub identities to a single DevTrack workspace, discover accessible repositories, import PR history, and receive incremental updates.

V1 is read-only. DevTrack must not create commits, comments, labels, branches, or pull requests.

## 2. GitHub App vs OAuth App

**Preferred:** GitHub App for a SaaS product because installation-based repository access and granular permissions are a better fit for workspace/repository authorization.

The product may also need a user authorization flow to identify and connect a person's GitHub identity. The exact combination of GitHub App user authorization and installation authorization should be chosen based on the required private-repository access model.

Do not casually mix OAuth App tokens, GitHub App user tokens, installation tokens, and personal access tokens. Model credential type and lifecycle explicitly.

Before implementation, verify current GitHub documentation for:
- GitHub App user authorization flow.
- Installation authorization flow.
- User access tokens and refresh behaviour, if applicable.
- Permission names and webhook events.
- Token expiration and revocation.
- API rate limits and secondary rate limits.

## 3. Permissions

Request only what the features need:

| Permission | Need |
|---|---|
| Metadata: read | Repository metadata |
| Pull requests: read | PR metadata, commits/files/reviews |
| Contents: read | Required when reading file/diff content for code analysis |
| Issues: read | Only if issue context is part of V1 |
| Checks/actions | Not required unless a defined feature needs it |

No write permissions in V1.

Explain to users why code/content access is requested and offer metadata-only mode where feasible.

## 4. Connection flow

1. Authenticated user selects **Connect GitHub** for a workspace.
2. API creates a cryptographically random, single-use OAuth state record.
3. State binds `userId`, `workspaceId`, redirect URI, expiry, and intended flow.
4. User is redirected to GitHub authorization.
5. GitHub redirects to the callback.
6. API validates state, expiry, one-time use, and initiating session/context.
7. API exchanges authorization code using server-side credentials.
8. API calls GitHub `GET /user`.
9. Persist stable numeric `githubUserId`, current login, profile metadata, and encrypted credential reference.
10. If this GitHub numeric ID is already connected to the workspace, require an explicit reconnect/update path rather than creating a duplicate.
11. Enqueue repository discovery.
12. Return the user to the client with connection status.

The callback must not accept a client-supplied workspace/user identity as authoritative. Use the validated state record.

## 5. Multiple identities

A DevTrack user may connect multiple GitHub accounts, for example:
- Company A identity: `yu899`
- Company B identity: `uiyt909`

Each is a separate `GitHubAccount` record keyed by numeric GitHub user ID. Do not assume one DevTrack account equals one GitHub account.

Support:
- Listing connected identities.
- Reauthorizing a single identity.
- Disconnecting one identity without affecting others.
- Mapping identities to employment periods.
- Mapping repositories to companies independently.

## 6. Repository discovery

Use the GitHub API appropriate to the credential type to list repositories accessible to the connected identity/installation.

Persist:
- GitHub repository numeric ID.
- Owner and repository name.
- Full name.
- Visibility.
- Archived/fork flags where available.
- Default branch.
- HTML URL.
- Permissions/access metadata as appropriate.

A repository can be accessible through more than one identity or installation. Prefer one canonical repository record per workspace + GitHub repository ID, with separate access records, rather than duplicate copies.

Let users select which repositories DevTrack should ingest. Deselecting a repository must stop future sync/analysis according to product policy.

## 7. Pull request ingestion

For each selected repository:
- Fetch open and closed PRs, including merged PRs.
- Fetch PR details.
- Fetch commits.
- Fetch changed-file metadata and patch where available.
- Fetch reviews.
- Fetch comments only if enabled and justified.
- Normalize source timestamps.
- Upsert records using stable GitHub identifiers.
- Create/update activity events.
- Record last-fetched timestamps and checkpoints.

Potential REST endpoints include:
- `GET /user`
- `GET /user/repos` (credential/access model dependent)
- `GET /repos/{owner}/{repo}/pulls`
- `GET /repos/{owner}/{repo}/pulls/{pull_number}`
- `GET /repos/{owner}/{repo}/pulls/{pull_number}/commits`
- `GET /repos/{owner}/{repo}/pulls/{pull_number}/files`
- `GET /repos/{owner}/{repo}/pulls/{pull_number}/reviews`
- `GET /repos/{owner}/{repo}/pulls/{pull_number}/comments`

The exact endpoint set and pagination behaviour must be checked against current GitHub docs and the chosen auth model.

## 8. Identity and authorship

Distinguish:
- Connected GitHub account.
- PR author.
- Commit author.
- Commit committer.
- Co-author metadata.
- Reviewer.
- Comment author.

A PR authored by one identity may contain commits authored by several people. Do not attribute every change in a PR to the connected account solely because the account can see or opened the PR.

The product should show attribution confidence and source evidence. Resume generation must not claim sole ownership where authorship is ambiguous.

## 9. Webhooks

Webhook endpoint:

`POST /webhooks/github`

Requirements:
- Verify `X-Hub-Signature-256` using constant-time comparison and the configured webhook secret.
- Validate expected content type and payload size.
- Persist/deduplicate by `X-GitHub-Delivery`.
- Persist only necessary event metadata/payload subset.
- Acknowledge quickly after durable enqueue/persist.
- Do not run AI analysis in the webhook request.
- Treat payloads as untrusted input.

Potential events:
- `pull_request`: opened, edited, synchronize, closed, reopened, ready_for_review
- `pull_request_review`
- `pull_request_review_comment` if comments are included
- `issues` only if issue events are used
- `installation`
- `installation_repositories`
- `repository`

On delivery:
1. Verify signature.
2. Deduplicate delivery ID.
3. Resolve workspace/installation.
4. Persist webhook event.
5. Enqueue an idempotent processing job.
6. Return success.
7. Worker fetches authoritative current GitHub resource state and upserts records.

Prefer fetching the current PR from GitHub rather than trusting the webhook body as the complete canonical state.

## 10. Rate limits and pagination

- Read rate-limit headers.
- Coordinate requests per credential/installation.
- Stop or delay when primary or secondary limits are reached.
- Apply exponential backoff with jitter for transient errors.
- Avoid concurrent pagination storms.
- Persist page/cursor checkpoints.
- Do not assume a page size or endpoint limit without verifying current docs.
- Expose partial sync state and rate-limit waits to the user.

## 11. Patch and file handling

GitHub's PR files endpoint may omit or truncate patch text. The backend must represent:
- patch available
- patch unavailable
- patch truncated/insufficient
- file metadata only
- retrieval failed

Never silently interpret missing patch content as an empty change.

Do not fetch entire repository contents indiscriminately. If additional context is needed for analysis, fetch only relevant files and bounded ranges, under consent and repository privacy settings.

## 12. Disconnect and revocation

When a user disconnects a GitHub identity:
- Mark credential disconnected/revoked.
- Stop new sync jobs.
- Cancel queued jobs where possible.
- Workers re-check account status before external requests.
- Remove or revoke stored credentials.
- Record audit event.
- Apply documented retention/deletion policy to imported GitHub data and derived AI content.

If GitHub access is revoked externally, transition to `REAUTH_REQUIRED` or `DISCONNECTED` based on the observed failure and request user action.

## 13. Failure handling

Classify failures:
- Authentication/revocation: reauthorization required.
- Permission denied: inaccessible resource; mark partial.
- Not found: deleted, renamed, or inaccessible; do not assume which without evidence.
- Rate limited: delay and retry.
- Network/5xx: retry.
- Invalid payload/schema: dead-letter and alert.
- Patch unavailable: continue metadata ingestion and mark analysis limitation.

## 14. Security checklist

- No token in URL, logs, or browser storage.
- OAuth state single-use, random, short-lived.
- Callback session binding.
- Token encryption and key rotation.
- Webhook HMAC verification.
- Minimal permissions.
- Secret scanning/redaction before AI submission.
- Explicit code-analysis consent.
- Repository-level exclusions.
- Credential deletion on disconnect according to policy.
