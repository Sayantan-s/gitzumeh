# DevTrack Sync Engine

## 1. Purpose

The sync engine imports GitHub data reliably, incrementally, and without blocking HTTP requests. It must support initial historical import, manual refresh, webhook-triggered updates, and periodic reconciliation.

The system can only import records that remain accessible through GitHub and the connected credential. “All history” means all accessible history returned by the authorized GitHub APIs, not deleted or inaccessible data.

## 2. Sync lifecycle

```text
User requests sync
       |
       v
Create SyncJob in PostgreSQL
       |
       v
Enqueue account/repository discovery
       |
       v
Discover selected repositories
       |
       v
For each repository:
  - PR list pagination
  - PR detail upsert
  - commits
  - files/patch metadata
  - reviews
  - optional comments
       |
       v
Normalize activity events
       |
       v
Persist checkpoints and progress
       |
       v
Mark completed / partial / failed
       |
       v
Enqueue eligible analysis and aggregation jobs
```

## 3. Sync types

| Type | Description |
|---|---|
| INITIAL | First historical import for an account/repository |
| INCREMENTAL | Fetch changes since last successful sync/checkpoint |
| MANUAL | User-requested refresh, with explicit scope |

Initial sync should fetch all accessible PRs for selected repositories. Incremental sync should use `updated_at` filters, webhooks, and periodic reconciliation. Webhooks alone are not a sufficient source of truth because deliveries can be missed or delayed.

## 4. BullMQ queues

Recommended queues:

| Queue | Purpose |
|---|---|
| `github-discovery` | Discover accounts/repositories |
| `github-sync` | Import PR resources |
| `github-webhooks` | Process verified webhook deliveries |
| `code-analysis` | Analyze PRs |
| `achievement` | Group and update achievements |
| `journal` | Generate summaries |
| `resume` | Generate resume documents |
| `maintenance` | Reconciliation, retention, stuck-job recovery |

Keep concurrency configurable per queue and per GitHub account.

## 5. Job payload contracts

Every workspace job includes:
- `workspaceId`
- target entity ID(s)
- `requestedByUserId` when user initiated
- correlation/request ID
- schema/version field if payload evolves

Example:

```ts
export type SyncAccountJob = {
  workspaceId: string;
  githubAccountId: string;
  syncJobId: string;
  syncType: "INITIAL" | "INCREMENTAL" | "MANUAL";
  repositoryIds?: string[];
  requestedByUserId?: string;
};

export type SyncPullRequestJob = {
  workspaceId: string;
  syncJobId: string;
  repositoryId: string;
  githubPullRequestNumber: number;
};
```

Do not place access tokens, source code, or large API payloads in queue data. Workers load credentials and domain data from secure storage.

## 6. Idempotency

Queue delivery is at-least-once. Each processor must safely run more than once.

Use:
- Upsert by `(repositoryId, PR number)` for PRs.
- Upsert by `(pullRequestId, githubSha)` for commits.
- Upsert by `(pullRequestId, githubReviewId)` for reviews.
- Upsert by stable file identity where possible; account for renames.
- Unique webhook delivery ID.
- Unique activity source key.
- Stable job keys for equivalent in-flight work.

A queue job being marked complete must not be the only record that work happened. Persist source data and checkpoint updates transactionally where possible.

## 7. Checkpointing

Checkpoint per:
- GitHub account
- repository
- resource type
- pagination cursor/page or updated-at boundary

Persist checkpoint only after successfully persisting the page's records. Avoid skipping data if a worker crashes between API retrieval and DB commit.

If endpoint pagination uses page numbers, store page and query window. If it uses cursors, store the opaque cursor. Do not assume cursors remain valid forever; support restart from a stable updated-at boundary when required.

## 8. Processing stages

1. Validate job and workspace access.
2. Check GitHub account is active.
3. Check repository remains selected and accessible.
4. Load/decrypt credential just in time.
5. Apply rate-limit coordinator.
6. Fetch one bounded page/resource.
7. Normalize API response.
8. Upsert source records.
9. Create/update activity events.
10. Commit checkpoint and progress.
11. Enqueue dependent work only after source persistence.
12. Release credential material from memory as soon as practical.

## 9. Rate-limit coordination

Track rate-limit state per credential/installation:
- remaining
- reset timestamp
- resource bucket where available
- secondary limit/backoff state
- last observed response

Use a Redis-backed limiter or distributed semaphore to coordinate multiple workers. On 403/429:
- inspect response headers/body
- determine primary vs secondary limit where possible
- pause the affected credential queue
- retry after reset/backoff
- do not hot-loop

## 10. Retry policy

Retry transient failures:
- network timeouts
- connection resets
- GitHub 5xx
- rate limits after reset
- temporary database/Redis issues

Do not blindly retry:
- invalid credentials
- missing permissions
- invalid resource IDs
- schema validation failures
- deleted/unavailable resources

Use exponential backoff with jitter, bounded attempts, and a dead-letter/review state. Record sanitized error codes.

## 11. Progress model

Progress should be truthful. Early in discovery, total PR count may be unknown. Return stage-based progress before totals are known.

Suggested stages:
- `QUEUED`
- `DISCOVERING_REPOSITORIES`
- `FETCHING_PULL_REQUESTS`
- `FETCHING_DETAILS`
- `FETCHING_COMMITS`
- `FETCHING_FILES`
- `FETCHING_REVIEWS`
- `NORMALIZING_ACTIVITY`
- `FINALIZING`
- terminal status

Counters:
- repositories discovered/processed
- PRs discovered/processed
- commits processed
- files processed
- reviews processed
- failed resources
- skipped/inaccessible resources

## 12. Webhook + reconciliation model

Webhooks enqueue a targeted refresh. The worker fetches authoritative resource state and upserts it.

Periodic reconciliation should:
- revisit recently updated PRs
- find changes missed by webhook delivery
- recover incomplete syncs
- validate account and repository access

Webhook events should be deduplicated by delivery ID. A duplicate delivery returns success without repeating side effects.

## 13. Downstream processing

After source records are persisted:
- create or update activity events
- enqueue PR analysis only if consent and repository policy permit
- enqueue achievement candidate refresh when analyses change
- mark summaries stale or enqueue regeneration

Avoid generating a full journal after every individual PR. Batch/debounce by workspace and period.

## 14. Cancellation and disconnect

A cancel request should:
- mark the job cancellation-requested
- stop scheduling new child jobs
- allow current bounded operation to finish or abort safely
- persist partial progress
- mark terminal `CANCELLED`

On GitHub account disconnect:
- reject new jobs
- cancel queued jobs
- workers re-check account status before each external API operation
- remove credential material according to secure deletion policy

## 15. Operational recovery

Provide scheduled jobs to:
- find stale RUNNING jobs
- re-enqueue recoverable work from checkpoints
- identify queue jobs with no durable SyncJob
- identify database jobs not represented in queue
- reconcile recent GitHub updates
- purge expired webhook payload details

Alert on growing queue lag, repeated rate-limit waits, repeated failures, and jobs stuck beyond configured thresholds.
