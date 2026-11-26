import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import {
  CurrentMembership,
  CurrentUser,
} from '../auth/current-user.decorator.js';
import { idSchema } from '../common/schemas.js';
import { WorkspaceMember } from '../tenancy/workspace.policy.js';
import {
  listSyncJobsSchema,
  startSyncSchema,
  type ListSyncJobs,
  type StartSync,
} from './sync.schemas.js';
import { SyncService } from './sync.service.js';

const id = { schema: idSchema };

@ApiTags('sync')
@Controller('workspaces/:workspaceId')
@WorkspaceMember()
export class SyncController {
  constructor(private readonly sync: SyncService) {}

  @Post('github/accounts/:accountId/sync')
  @HttpCode(202)
  @Idempotent()
  start(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('accountId', id) accountId: string,
    @Body({ schema: startSyncSchema }) body: StartSync,
    @Req() req: Request,
  ) {
    return this.sync.start(user, m, accountId, body, req.requestId);
  }

  @Get('github/accounts/:accountId/sync-status')
  accountStatus(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('accountId', id) accountId: string,
  ) {
    return this.sync.accountStatus(m, accountId);
  }

  @Get('sync-jobs')
  list(
    @CurrentMembership() m: WorkspaceMembership,
    @Query({ schema: listSyncJobsSchema }) q: ListSyncJobs,
  ) {
    return this.sync.list(m, q);
  }

  @Get('sync-jobs/:jobId')
  get(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('jobId', id) jobId: string,
  ) {
    return this.sync.get(m, jobId);
  }

  @Post('sync-jobs/:jobId/retry')
  @HttpCode(202)
  @Idempotent()
  retry(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('jobId', id) jobId: string,
    @Req() req: Request,
  ) {
    return this.sync.retry(user, m, jobId, req.requestId);
  }

  @Post('sync-jobs/:jobId/cancel')
  @HttpCode(200)
  cancel(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('jobId', id) jobId: string,
  ) {
    return this.sync.cancel(m, jobId);
  }

  @Post('repositories/:repositoryId/sync')
  @HttpCode(202)
  @Idempotent()
  syncRepository(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('repositoryId', id) repositoryId: string,
    @Req() req: Request,
  ) {
    return this.sync.syncRepository(user, m, repositoryId, req.requestId);
  }

  @Get('repositories/:repositoryId/sync-status')
  repositoryStatus(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('repositoryId', id) repositoryId: string,
  ) {
    return this.sync.repositoryStatus(m, repositoryId);
  }
}
