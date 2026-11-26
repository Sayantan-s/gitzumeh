import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { z } from 'zod';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import {
  CurrentMembership,
  CurrentUser,
} from '../auth/current-user.decorator.js';
import { idSchema } from '../common/schemas.js';
import { WorkspaceMember } from '../tenancy/workspace.policy.js';
import {
  createAchievementSchema,
  evidenceSchema,
  listAchievementsSchema,
  mergeSchema,
  splitSchema,
  updateAchievementSchema,
  type CreateAchievement,
  type ListAchievements,
  type UpdateAchievement,
} from './achievements.schemas.js';
import { AchievementsService } from './achievements.service.js';

const id = { schema: idSchema };

@ApiTags('achievements')
@Controller('workspaces/:workspaceId/achievements')
@WorkspaceMember()
export class AchievementsController {
  constructor(private readonly achievements: AchievementsService) {}

  @Get()
  list(
    @CurrentMembership() m: WorkspaceMembership,
    @Query({ schema: listAchievementsSchema }) q: ListAchievements,
  ) {
    return this.achievements.list(m, q);
  }

  @Post()
  create(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Body({ schema: createAchievementSchema }) body: CreateAchievement,
  ) {
    return this.achievements.create(u, m, body);
  }

  @Get(':achievementId')
  get(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('achievementId', id) achievementId: string,
  ) {
    return this.achievements.get(m, achievementId);
  }

  @Patch(':achievementId')
  update(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('achievementId', id) achievementId: string,
    @Body({ schema: updateAchievementSchema }) body: UpdateAchievement,
  ) {
    return this.achievements.update(m, achievementId, body);
  }

  @Post(':achievementId/approve')
  @HttpCode(200)
  approve(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('achievementId', id) achievementId: string,
    @Req() req: Request,
  ) {
    return this.achievements.approve(u, m, achievementId, req.requestId);
  }

  @Post(':achievementId/reject')
  @HttpCode(200)
  reject(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('achievementId', id) achievementId: string,
    @Req() req: Request,
  ) {
    return this.achievements.reject(u, m, achievementId, req.requestId);
  }

  @Post(':achievementId/merge')
  @HttpCode(200)
  merge(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('achievementId', id) achievementId: string,
    @Body({ schema: mergeSchema }) body: z.infer<typeof mergeSchema>,
  ) {
    return this.achievements.merge(m, achievementId, body.achievementIds);
  }

  @Post(':achievementId/split')
  @HttpCode(200)
  split(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('achievementId', id) achievementId: string,
    @Body({ schema: splitSchema }) body: z.infer<typeof splitSchema>,
  ) {
    return this.achievements.split(
      u,
      m,
      achievementId,
      body.pullRequestIds,
      body.title,
    );
  }

  @Put(':achievementId/evidence')
  evidence(
    @CurrentMembership() m: WorkspaceMembership,
    @Param('achievementId', id) achievementId: string,
    @Body({ schema: evidenceSchema }) body: z.infer<typeof evidenceSchema>,
  ) {
    return this.achievements.replaceEvidence(
      m,
      achievementId,
      body.pullRequestIds,
    );
  }
}
