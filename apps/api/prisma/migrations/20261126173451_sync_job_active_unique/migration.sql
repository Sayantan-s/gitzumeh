-- At most one QUEUED or RUNNING sync per GitHub account (sync-engine.md §6:
-- "stable job keys for equivalent in-flight work"). Prisma can't express partial
-- indexes, so this lives in SQL; SyncScheduler maps the violation to SYNC_ALREADY_RUNNING.
CREATE UNIQUE INDEX "SyncJob_one_active_per_account"
  ON "SyncJob" ("githubAccountId")
  WHERE status IN ('QUEUED', 'RUNNING');

-- One active (unconsumed, unexpired) invitation per workspace + email.
CREATE UNIQUE INDEX "Invitation_one_open_per_email"
  ON "Invitation" ("workspaceId", email)
  WHERE "acceptedAt" IS NULL AND "revokedAt" IS NULL;
