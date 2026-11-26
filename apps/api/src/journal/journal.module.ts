import { Module } from '@nestjs/common';
import { ConsentCoreService } from '../consent/consent-core.service.js';
import { JournalController } from './journal.controller.js';
import { JournalService } from './journal.service.js';

@Module({
  controllers: [JournalController],
  providers: [JournalService, ConsentCoreService],
})
export class JournalModule {}
