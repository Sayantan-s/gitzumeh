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
import { paginationSchema, type Pagination } from '../common/pagination.js';
import { idSchema } from '../common/schemas.js';
import { WorkspaceMember } from '../tenancy/workspace.policy.js';
import {
  analyzeSchema,
  listAnalysesSchema,
  listPullRequestsSchema,
  type Analyze,
  type ListAnalyses,
  type ListPullRequests,
} from './pull-requests.schemas.js';
import { PullRequestsService } from './pull-requests.service.js';

const id = { schema: idSchema };

@ApiTags('pull-requests')
@Controller('workspaces/:workspaceId')
@WorkspaceMember()
export class PullRequestsController {
  constructor(private readonly prs: PullRequestsService) {}

  @Get('pull-requests')
  list(
    @CurrentMembership() m: WorkspaceMembership,
    @Query({ schema: listPullRequestsSchema }) q: ListPullRequests,
  ) {
    return this.prs.list(m, q);
  }

  @Get('repositories/:repositoryId/pull-requests')
  listForRepository(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('repositoryId', id) repositoryId: string,
    @Query({ schema: listPullRequestsSchema }) q: ListPullRequests,
  ) {
    return this.prs.listForRepository(m, repositoryId, q);
  }

  @Get('pull-requests/:pullRequestId')
  get(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('pullRequestId', id) prId: string,
  ) {
    return this.prs.get(m, prId);
  }

  @Get('pull-requests/:pullRequestId/commits')
  commits(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('pullRequestId', id) prId: string,
    @Query({ schema: paginationSchema }) p: Pagination,
  ) {
    return this.prs.commits(m, prId, p);
  }

  @Get('pull-requests/:pullRequestId/files')
  files(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('pullRequestId', id) prId: string,
    @Query({ schema: paginationSchema }) p: Pagination,
  ) {
    return this.prs.files(m, prId, p);
  }

  @Get('pull-requests/:pullRequestId/reviews')
  reviews(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('pullRequestId', id) prId: string,
    @Query({ schema: paginationSchema }) p: Pagination,
  ) {
    return this.prs.reviews(m, prId, p);
  }

  @Get('pull-requests/:pullRequestId/comments')
  comments(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('pullRequestId', id) prId: string,
  ) {
    return this.prs.comments(m, prId);
  }

  @Get('pull-requests/:pullRequestId/analysis')
  analysis(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('pullRequestId', id) prId: string,
  ) {
    return this.prs.latestAnalysis(m, prId);
  }

  @Post('pull-requests/:pullRequestId/analyze')
  @HttpCode(202)
  @Idempotent()
  analyze(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('pullRequestId', id) prId: string,
    @Body({ schema: analyzeSchema }) body: Analyze,
    @Req() req: Request,
  ) {
    return this.prs.analyze(u, m, prId, body, false, req.requestId);
  }

  @Post('pull-requests/:pullRequestId/reanalyze')
  @HttpCode(202)
  @Idempotent()
  reanalyze(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('pullRequestId', id) prId: string,
    @Body({ schema: analyzeSchema }) body: Analyze,
    @Req() req: Request,
  ) {
    return this.prs.analyze(u, m, prId, body, true, req.requestId);
  }

  @Get('analyses')
  listAnalyses(
    @CurrentMembership() m: WorkspaceMembership,
    @Query({ schema: listAnalysesSchema }) q: ListAnalyses,
  ) {
    return this.prs.listAnalyses(m, q);
  }

  @Get('analyses/:analysisId')
  getAnalysis(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('analysisId', id) analysisId: string,
  ) {
    return this.prs.getAnalysis(m, analysisId);
  }

  @Get('analyses/:analysisId/status')
  analysisStatus(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('analysisId', id) analysisId: string,
  ) {
    return this.prs.analysisStatus(m, analysisId);
  }
}
