# DevTrack API

NestJS 12 modular monolith with two processes from one codebase:

| Process | Entry | Does |
|---|---|---|
| API | `src/main.ts` | REST under `/api/v1`, Better Auth under `/api/auth/*`, GitHub webhooks at `/webhooks/github`, health at `/health/{live,ready}`, OpenAPI at `/docs` |
| Worker | `src/worker.ts` | BullMQ consumers (discovery, sync, webhooks, analysis, achievements, journal, resume, privacy) and maintenance schedules |

Stack: PostgreSQL + Prisma 7, Redis + BullMQ, Better Auth (sessions) + `@nestjs/authorization` (workspace roles), Octokit (GitHub App, read-only), **Google Gemini via `@google/genai`** behind the `AiProvider` abstraction. Specs live in [`.docs/`](./.docs).

## Local setup

```sh
cp .env.example .env              # then fill in the REQUIRED values (see below)
yarn workspace api infra:up       # Postgres 17 + Redis 7 (docker compose)
yarn workspace api db:deploy      # apply migrations
yarn workspace api start:dev      # API on http://localhost:3002
yarn workspace api start:worker:dev
```

Checks: `yarn workspace api lint`, `check-types`, `test` (unit), `test:e2e` (needs Postgres + Redis running; each spec file gets its own schema), `build`.

## Environment

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL`, `REDIS_URL` | yes | defaults match `docker-compose.yml` |
| `BETTER_AUTH_SECRET` | yes | ≥32 chars: `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | yes | public origin of this API |
| `WEB_ORIGIN` | yes | comma-separated browser origins (CORS + Better Auth trusted origins) |
| `TOKEN_ENCRYPTION_KEYS` | yes | `v1:<base64 32 bytes>[,v0:<old key>]`, newest first; old versions stay for decryption |
| `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET` | for GitHub features | see below; without them GitHub routes answer `DEPENDENCY_UNAVAILABLE` |
| `GITHUB_CONNECT_REDIRECT_URL` | no | where the browser lands after connecting |
| `GEMINI_API_KEY` | for AI features | Google AI Studio key |
| `GEMINI_MODEL` | no | default `gemini-2.5-flash`; set to the model you want |
| `GEMINI_INPUT_COST_PER_MTOK`, `GEMINI_OUTPUT_COST_PER_MTOK` | no | used only for usage cost estimates |
| `AI_MONTHLY_TOKEN_LIMIT`, `THROTTLE_LIMIT` | no | per-workspace AI budget; per-user/IP request limit per minute |
| `QUEUE_PREFIX` | no | BullMQ key prefix (tests use their own) |

## GitHub App setup

Create a GitHub App (Settings → Developer settings → GitHub Apps):

- **Callback URL**: `${BETTER_AUTH_URL}/api/v1/github/callback`
- **Expire user authorization tokens**: on (DevTrack refreshes them).
- **Request user authorization (OAuth) during installation**: off. DevTrack starts authorization itself with a signed, single-use state.
- **Setup URL** (optional): your web app's GitHub settings page.
- **Webhook URL**: `${BETTER_AUTH_URL}/webhooks/github` (locally, a tunnel such as smee.io). **Secret**: `GITHUB_WEBHOOK_SECRET`.
- **Repository permissions**, all read-only: Metadata, Pull requests, Contents. Nothing else, and no write permissions.
- **Subscribe to events**: Pull request, Pull request review, Installation (implicit), Installation repositories, Repository.

Flow: `GET /api/v1/github/connect?workspaceId=…` → GitHub → callback → account stored (tokens AES-256-GCM encrypted) → repository discovery. Users install the App on the repositories they want (`installUrl` in `GET …/github/accounts`); a user token only reaches repositories where the App is installed.

## Notes

- Repositories are **not** selected by default. Select them (`PATCH …/repositories/:id`), then start a sync.
- AI analysis needs three things: the repository's `aiAnalysisEnabled`, the PR author's consent (`POST …/consents` with the current `policyVersion`), and available usage budget. Merged PRs are analyzed automatically once all three hold. Diffs are fetched just in time, redacted, bounded, and never stored.
- Run `prisma migrate deploy` as a release step, not on every replica start.
- Observability: `npx @nestjs/observe link` writes the Observe keys into `.env` (sends nothing until linked, and only in production).
