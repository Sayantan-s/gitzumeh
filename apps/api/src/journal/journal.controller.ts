import {
  Body,
  Controller,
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
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import {
  CurrentMembership,
  CurrentUser,
} from '../auth/current-user.decorator.js';
import { idSchema } from '../common/schemas.js';
import { WorkspaceMember } from '../tenancy/workspace.policy.js';
import {
  editSummarySchema,
  generateSummarySchema,
  listSummariesSchema,
  type EditSummary,
  type GenerateSummary,
  type ListSummaries,
} from './journal.schemas.js';
import { JournalService } from './journal.service.js';

const id = { schema: idSchema };

@ApiTags('journal')
@Controller('workspaces/:workspaceId/journal')
@WorkspaceMember()
export class JournalController {
  constructor(private readonly journal: JournalService) {}

  @Get()
  list(
    @CurrentMembership() m: WorkspaceMembership,
    @Query({ schema: listSummariesSchema }) q: ListSummaries,
  ) {
    return this.journal.list(m, q);
  }

  @Post('generate')
  @HttpCode(202)
  @Idempotent()
  generate(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Body({ schema: generateSummarySchema }) body: GenerateSummary,
    @Req() req: Request,
  ) {
    return this.journal.generate(u, m, body, req.requestId);
  }

  @Get(':summaryId')
  get(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('summaryId', id) summaryId: string,
  ) {
    return this.journal.get(m, summaryId);
  }

  @Patch(':summaryId')
  edit(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('summaryId', id) summaryId: string,
    @Body({ schema: editSummarySchema }) body: EditSummary,
  ) {
    return this.journal.edit(m, summaryId, body);
  }

  @Post(':summaryId/regenerate')
  @HttpCode(202)
  @Idempotent()
  regenerate(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('summaryId', id) summaryId: string,
    @Req() req: Request,
  ) {
    return this.journal.regenerate(u, m, summaryId, req.requestId);
  }
}
