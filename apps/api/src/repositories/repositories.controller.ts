import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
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
import { idSchema } from '../common/schemas.js';
import {
  WorkspaceAdmin,
  WorkspaceMember,
} from '../tenancy/workspace.policy.js';
import {
  listRepositoriesSchema,
  updateRepositorySchema,
  type ListRepositories,
  type UpdateRepository,
} from './repositories.schemas.js';
import { RepositoriesService } from './repositories.service.js';

@ApiTags('repositories')
@Controller('workspaces/:workspaceId/repositories')
export class RepositoriesController {
  constructor(private readonly repositories: RepositoriesService) {}

  @Get()
  @WorkspaceMember()
  list(
    @CurrentMembership() m: WorkspaceMembership,
    @Query({ schema: listRepositoriesSchema }) q: ListRepositories,
  ) {
    return this.repositories.list(m, q);
  }

  @Get(':repositoryId')
  @WorkspaceMember()
  get(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('repositoryId', { schema: idSchema }) id: string,
  ) {
    return this.repositories.get(m, id);
  }

  @Patch(':repositoryId')
  @WorkspaceAdmin()
  update(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('repositoryId', { schema: idSchema }) id: string,
    @Body({ schema: updateRepositorySchema }) body: UpdateRepository,
    @Req() req: Request,
  ) {
    return this.repositories.update(user, m, id, body, req.requestId);
  }
}
