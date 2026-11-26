import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import {
  CurrentMembership,
  CurrentUser,
} from '../auth/current-user.decorator.js';
import { idSchema } from '../common/schemas.js';
import { WorkspaceMember } from '../tenancy/workspace.policy.js';
import { ConsentService } from './consent.service.js';

const grantSchema = z.strictObject({
  scope: z.enum([
    'PR_DIFF_ANALYSIS',
    'PR_METADATA_ANALYSIS',
    'JOURNAL_GENERATION',
    'RESUME_GENERATION',
  ]),
  policyVersion: z.string().min(1).max(32),
});

@ApiTags('consent')
@Controller('workspaces/:workspaceId/consents')
@WorkspaceMember()
export class ConsentController {
  constructor(private readonly consents: ConsentService) {}

  @Get('policy')
  policy() {
    return this.consents.policy();
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
  ) {
    return this.consents.list(user, m);
  }

  @Post()
  grant(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Body({ schema: grantSchema }) body: z.infer<typeof grantSchema>,
    @Req() req: Request,
  ) {
    return this.consents.grant(
      user,
      m,
      body.scope,
      body.policyVersion,
      req.requestId,
    );
  }

  @Post(':consentId/revoke')
  @HttpCode(200)
  revoke(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('consentId', { schema: idSchema }) id: string,
    @Req() req: Request,
  ) {
    return this.consents.revoke(user, m, id, req.requestId);
  }
}
