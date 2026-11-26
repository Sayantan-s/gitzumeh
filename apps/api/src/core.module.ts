import { Module } from '@nestjs/common';
import { AuditModule } from './audit/audit.module.js';
import { AppConfigModule } from './config/config.module.js';
import { CryptoModule } from './crypto/crypto.module.js';
import { DatabaseModule } from './database/database.module.js';
import { QueueModule } from './queue/queue.module.js';
import { RedisModule } from './redis/redis.module.js';
import { UsageCoreModule } from './usage/usage-core.module.js';

/** Infrastructure shared by the API and worker processes. */
@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    RedisModule,
    CryptoModule,
    QueueModule,
    AuditModule,
    UsageCoreModule,
  ],
})
export class CoreModule {}
