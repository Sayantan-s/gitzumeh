import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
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
import {
  WorkspaceAdmin,
  WorkspaceMember,
} from '../tenancy/workspace.policy.js';
import {
  deletionRequestSchema,
  updatePrivacySettingsSchema,
  type DeletionRequest,
  type UpdatePrivacySettings,
} from './privacy.schemas.js';
import { PrivacyService } from './privacy.service.js';

const id = { schema: idSchema };

@ApiTags('privacy')
@Controller('workspaces/:workspaceId/privacy')
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get('settings')
  @WorkspaceMember()
  settings(@CurrentMembership() m: WorkspaceMembership) {
    return this.privacy.settings(m);
  }

  @Patch('settings')
  @WorkspaceAdmin()
  update(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Body({ schema: updatePrivacySettingsSchema }) body: UpdatePrivacySettings,
    @Req() req: Request,
  ) {
    return this.privacy.updateSettings(u, m, body, req.requestId);
  }

  @Post('data-export')
  @HttpCode(202)
  @Idempotent()
  @WorkspaceMember()
  export(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Req() req: Request,
  ) {
    return this.privacy.requestExport(u, m, req.requestId);
  }

  @Get('data-exports/:requestId')
  @WorkspaceMember()
  getExport(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('requestId', id) requestId: string,
  ) {
    return this.privacy.getExport(u, m, requestId);
  }

  @Post('deletion-requests')
  @HttpCode(202)
  @Idempotent()
  @WorkspaceAdmin()
  deletion(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Body({ schema: deletionRequestSchema }) body: DeletionRequest,
    @Req() req: Request,
  ) {
    return this.privacy.requestDeletion(u, m, body, req.requestId);
  }

  @Get('deletion-requests/:requestId')
  @WorkspaceAdmin()
  getDeletion(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('requestId', id) requestId: string,
  ) {
    return this.privacy.getDeletion(m, requestId);
  }
}
