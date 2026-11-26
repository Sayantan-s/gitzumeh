import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { z } from 'zod';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import {
  CurrentMembership,
  CurrentUser,
} from '../auth/current-user.decorator.js';
import type { Pagination } from '../common/pagination.js';
import { idSchema } from '../common/schemas.js';
import { WorkspaceMember } from '../tenancy/workspace.policy.js';
import {
  exportResumeSchema,
  generateResumeSchema,
  listResumesSchema,
  updateResumeSchema,
  type GenerateResume,
  type UpdateResume,
} from './resume.schemas.js';
import { ResumeService } from './resume.service.js';

const id = { schema: idSchema };

@ApiTags('resumes')
@Controller('workspaces/:workspaceId/resumes')
@WorkspaceMember()
export class ResumeController {
  constructor(private readonly resumes: ResumeService) {}

  @Post('generate')
  @HttpCode(202)
  @Idempotent()
  generate(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Body({ schema: generateResumeSchema }) body: GenerateResume,
    @Req() req: Request,
  ) {
    return this.resumes.generate(u, m, body, req.requestId);
  }

  @Get()
  list(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Query({ schema: listResumesSchema }) p: Pagination,
  ) {
    return this.resumes.list(m, u, p);
  }

  @Get(':resumeId')
  get(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('resumeId', id) resumeId: string,
  ) {
    return this.resumes.get(m, u, resumeId);
  }

  @Patch(':resumeId')
  update(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('resumeId', id) resumeId: string,
    @Body({ schema: updateResumeSchema }) body: UpdateResume,
  ) {
    return this.resumes.update(m, u, resumeId, body);
  }

  @Delete(':resumeId')
  @HttpCode(204)
  async remove(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('resumeId', id) resumeId: string,
  ) {
    await this.resumes.remove(m, u, resumeId);
  }

  @Post(':resumeId/regenerate')
  @HttpCode(202)
  @Idempotent()
  regenerate(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('resumeId', id) resumeId: string,
    @Req() req: Request,
  ) {
    return this.resumes.regenerate(u, m, resumeId, req.requestId);
  }

  @Post(':resumeId/export')
  @HttpCode(200)
  export(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('resumeId', id) resumeId: string,
    @Body({ schema: exportResumeSchema })
    body: z.infer<typeof exportResumeSchema>,
  ) {
    return this.resumes.export(m, u, resumeId, body.format);
  }
}
