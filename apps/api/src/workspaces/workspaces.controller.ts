import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { Can } from '@nestjs/authorization';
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
  WorkspaceOwner,
} from '../tenancy/workspace.policy.js';
import {
  acceptInvitationSchema,
  createWorkspaceSchema,
  inviteMemberSchema,
  updateMemberSchema,
  updateWorkspaceSchema,
  type CreateWorkspace,
  type InviteMember,
  type UpdateMember,
  type UpdateWorkspace,
} from './workspaces.schemas.js';
import { WorkspacesService } from './workspaces.service.js';

@ApiTags('workspaces')
@Controller()
export class WorkspacesController {
  constructor(private readonly workspaces: WorkspacesService) {}

  @Get('workspaces')
  @Can.Anyone()
  list(@CurrentUser() user: AuthUser) {
    return this.workspaces.list(user);
  }

  @Post('workspaces')
  @Can.Anyone()
  create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createWorkspaceSchema }) body: CreateWorkspace,
    @Req() req: Request,
  ) {
    return this.workspaces.create(user, body, req.requestId);
  }

  @Post('invitations/accept')
  @HttpCode(200)
  @Can.Anyone()
  accept(
    @CurrentUser() user: AuthUser,
    @Body({ schema: acceptInvitationSchema }) body: { token: string },
    @Req() req: Request,
  ) {
    return this.workspaces.acceptInvitation(user, body.token, req.requestId);
  }

  @Get('workspaces/:workspaceId')
  @WorkspaceMember()
  get(@CurrentMembership() m: WorkspaceMembership) {
    return this.workspaces.get(m);
  }

  @Patch('workspaces/:workspaceId')
  @WorkspaceAdmin()
  update(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Body({ schema: updateWorkspaceSchema }) body: UpdateWorkspace,
    @Req() req: Request,
  ) {
    return this.workspaces.update(user, m, body, req.requestId);
  }

  @Delete('workspaces/:workspaceId')
  @HttpCode(204)
  @WorkspaceOwner()
  async remove(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Req() req: Request,
  ) {
    await this.workspaces.remove(user, m, req.requestId);
  }

  @Get('workspaces/:workspaceId/members')
  @WorkspaceMember()
  members(@CurrentMembership() m: WorkspaceMembership) {
    return this.workspaces.members(m);
  }

  @Post('workspaces/:workspaceId/members/invitations')
  @WorkspaceAdmin()
  invite(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Body({ schema: inviteMemberSchema }) body: InviteMember,
    @Req() req: Request,
  ) {
    return this.workspaces.invite(user, m, body, req.requestId);
  }

  @Patch('workspaces/:workspaceId/members/:membershipId')
  @WorkspaceAdmin()
  updateMember(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('membershipId', { schema: idSchema }) membershipId: string,
    @Body({ schema: updateMemberSchema }) body: UpdateMember,
    @Req() req: Request,
  ) {
    return this.workspaces.updateMember(
      user,
      m,
      membershipId,
      body,
      req.requestId,
    );
  }

  @Delete('workspaces/:workspaceId/members/:membershipId')
  @HttpCode(204)
  @WorkspaceAdmin()
  async removeMember(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('membershipId', { schema: idSchema }) membershipId: string,
    @Req() req: Request,
  ) {
    await this.workspaces.removeMember(user, m, membershipId, req.requestId);
  }

  @Post('workspaces/:workspaceId/leave')
  @HttpCode(204)
  @WorkspaceMember()
  async leave(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Req() req: Request,
  ) {
    await this.workspaces.leave(user, m, req.requestId);
  }
}
