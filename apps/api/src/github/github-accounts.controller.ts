import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import {
  CurrentMembership,
  CurrentUser,
} from '../auth/current-user.decorator.js';
import { paginationSchema, type Pagination } from '../common/pagination.js';
import { idSchema } from '../common/schemas.js';
import {
  WorkspaceAdmin,
  WorkspaceMember,
} from '../tenancy/workspace.policy.js';
import { GitHubAccountsService } from './github-accounts.service.js';

@ApiTags('github')
@Controller('workspaces/:workspaceId/github/accounts')
export class GitHubAccountsController {
  constructor(private readonly accounts: GitHubAccountsService) {}

  @Get()
  @WorkspaceMember()
  list(@CurrentMembership() m: WorkspaceMembership) {
    return this.accounts.list(m);
  }

  @Get(':accountId')
  @WorkspaceMember()
  get(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('accountId', { schema: idSchema }) accountId: string,
  ) {
    return this.accounts.get(m, accountId);
  }

  @Post(':accountId/validate')
  @HttpCode(200)
  @WorkspaceMember()
  validate(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('accountId', { schema: idSchema }) accountId: string,
  ) {
    return this.accounts.validate(m, accountId);
  }

  @Delete(':accountId')
  @HttpCode(204)
  @WorkspaceAdmin()
  async disconnect(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('accountId', { schema: idSchema }) accountId: string,
    @Req() req: Request,
  ) {
    await this.accounts.disconnect(user, m, accountId, req.requestId);
  }

  @Get(':accountId/repositories')
  @WorkspaceMember()
  repositories(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('accountId', { schema: idSchema }) accountId: string,
    @Query({ schema: paginationSchema }) page: Pagination,
  ) {
    return this.accounts.repositories(m, accountId, page);
  }

  @Post(':accountId/repositories/sync')
  @HttpCode(202)
  @WorkspaceMember()
  refresh(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('accountId', { schema: idSchema }) accountId: string,
    @Req() req: Request,
  ) {
    return this.accounts.refreshRepositories(user, m, accountId, req.requestId);
  }
}
