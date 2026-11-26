import { Module } from '@nestjs/common';
import { AchievementsController } from './achievements.controller.js';
import { AchievementsService } from './achievements.service.js';
import { AchievementCompanyResolver } from './company-resolver.service.js';

@Module({
  controllers: [AchievementsController],
  providers: [AchievementsService, AchievementCompanyResolver],
})
export class AchievementsModule {}
