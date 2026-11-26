import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../database/prisma.service.js';

export const SYNC_STAGES = [
  'QUEUED',
  'DISCOVERING_REPOSITORIES',
  'FETCHING_PULL_REQUESTS',
  'FETCHING_DETAILS',
  'FETCHING_COMMITS',
  'FETCHING_FILES',
  'FETCHING_REVIEWS',
  'NORMALIZING_ACTIVITY',
  'FINALIZING',
  'DONE',
] as const;
export type SyncStage = (typeof SYNC_STAGES)[number];

export const PROGRESS_COUNTERS = [
  'reposTotal',
  'reposDone',
  'reposFailed',
  'prsDiscovered',
  'prsProcessed',
  'prsSkippedUnchanged',
  'commitsProcessed',
  'filesProcessed',
  'reviewsProcessed',
  'failedResources',
  'skippedResources',
] as const;
export type ProgressCounter = (typeof PROGRESS_COUNTERS)[number];
export type Progress = Partial<Record<ProgressCounter, number>>;

/**
 * Atomically adds to JSON counters (several repo jobs update one SyncJob at once)
 * and returns the new totals. Keys come from a fixed whitelist, never input.
 */
export async function incrementProgress(
  prisma: PrismaService,
  syncJobId: string,
  delta: Progress,
): Promise<Progress> {
  const entries = Object.entries(delta).filter(
    ([k, v]) => (PROGRESS_COUNTERS as readonly string[]).includes(k) && v,
  );
  if (entries.length === 0) return {};
  const parts = entries.map(
    ([k, v]) =>
      Prisma.sql`${k}::text, COALESCE((progress->>${k})::int, 0) + ${v as number}::int`,
  );
  const rows = await prisma.$queryRaw<{ progress: Progress }[]>`
    UPDATE "SyncJob"
    SET progress = COALESCE(progress, '{}'::jsonb) || jsonb_build_object(${Prisma.join(parts)}),
        "heartbeatAt" = now(), "updatedAt" = now()
    WHERE id = ${syncJobId}
    RETURNING progress`;
  return rows[0]?.progress ?? {};
}

export async function setStage(
  prisma: PrismaService,
  syncJobId: string,
  stage: SyncStage,
) {
  await prisma.syncJob.updateMany({
    where: { id: syncJobId, status: 'RUNNING' },
    data: { stage, heartbeatAt: new Date() },
  });
}

export async function addWarning(
  prisma: PrismaService,
  syncJobId: string,
  warning: { code: string; repositoryId?: string; detail?: string },
) {
  await prisma.$executeRaw`
    UPDATE "SyncJob"
    SET warnings = COALESCE(warnings, '[]'::jsonb) || jsonb_build_array(${JSON.stringify({ ...warning, at: new Date().toISOString() })}::jsonb)
    WHERE id = ${syncJobId} AND jsonb_array_length(COALESCE(warnings, '[]'::jsonb)) < 200`;
}
