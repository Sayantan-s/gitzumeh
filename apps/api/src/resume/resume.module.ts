import { Module } from '@nestjs/common';
import { ConsentCoreService } from '../consent/consent-core.service.js';
import { ResumeController } from './resume.controller.js';
import { ResumeService } from './resume.service.js';

@Module({
  controllers: [ResumeController],
  providers: [ResumeService, ConsentCoreService],
})
export class ResumeModule {}
