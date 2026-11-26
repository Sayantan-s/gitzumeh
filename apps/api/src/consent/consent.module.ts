import { Module } from '@nestjs/common';
import { CodeAnalysisCoreModule } from '../code-analysis/code-analysis-core.module.js';
import { ConsentController } from './consent.controller.js';
import { ConsentService } from './consent.service.js';

@Module({
  imports: [CodeAnalysisCoreModule],
  controllers: [ConsentController],
  providers: [ConsentService],
})
export class ConsentModule {}
