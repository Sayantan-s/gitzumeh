import { AppException, ErrorCode } from '../common/error-codes.js';

/** True when a SyncScheduler.create() lost the race to an already-running job. */
export const conflictCode = (e: unknown) =>
  e instanceof AppException && e.code === ErrorCode.SYNC_ALREADY_RUNNING;
