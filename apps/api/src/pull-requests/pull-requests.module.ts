import { Module } from '@nestjs/common';
import { CodeAnalysisCoreModule } from '../code-analysis/code-analysis-core.module.js';
import { PullRequestsController } from './pull-requests.controller.js';
import { PullRequestsService } from './pull-requests.service.js';

@Module({
  imports: [CodeAnalysisCoreModule],
  controllers: [PullRequestsController],
  providers: [PullRequestsService],
})
export class PullRequestsModule {}
