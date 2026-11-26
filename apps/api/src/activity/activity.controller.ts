import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthUser, WorkspaceMembership } from '../auth/auth.types.js';
import {
  CurrentMembership,
  CurrentUser,
} from '../auth/current-user.decorator.js';
import { dateSchema } from '../common/schemas.js';
import { WorkspaceMember } from '../tenancy/workspace.policy.js';
import {
  dailyQuerySchema,
  heatmapQuerySchema,
  rollupQuerySchema,
  timelineQuerySchema,
  type DailyQuery,
  type HeatmapQuery,
  type RollupQuery,
  type TimelineQuery,
} from './activity.schemas.js';
import { ActivityService } from './activity.service.js';

@ApiTags('activity')
@Controller('workspaces/:workspaceId/activity')
@WorkspaceMember()
export class ActivityController {
  constructor(private readonly activity: ActivityService) {}

  @Get('heatmap')
  heatmap(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Query({ schema: heatmapQuerySchema }) q: HeatmapQuery,
  ) {
    return this.activity.heatmap(u, m, q);
  }

  @Get('daily/:date')
  daily(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Param('date', { schema: dateSchema }) date: string,
    @Query({ schema: dailyQuerySchema }) q: DailyQuery,
  ) {
    return this.activity.daily(u, m, date, q);
  }

  @Get('timeline')
  timeline(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Query({ schema: timelineQuerySchema }) q: TimelineQuery,
  ) {
    return this.activity.timeline(u, m, q);
  }

  @Get('weekly')
  weekly(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Query({ schema: rollupQuerySchema }) q: RollupQuery,
  ) {
    return this.activity.rollup(u, m, 'week', q);
  }

  @Get('monthly')
  monthly(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Query({ schema: rollupQuerySchema }) q: RollupQuery,
  ) {
    return this.activity.rollup(u, m, 'month', q);
  }

  @Get('quarterly')
  quarterly(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Query({ schema: rollupQuerySchema }) q: RollupQuery,
  ) {
    return this.activity.rollup(u, m, 'quarter', q);
  }

  @Get('yearly')
  yearly(
    @CurrentUser() u: AuthUser,
    @CurrentMembership() m: WorkspaceMembership,
    @Query({ schema: rollupQuerySchema }) q: RollupQuery,
  ) {
    return this.activity.rollup(u, m, 'year', q);
  }
}
