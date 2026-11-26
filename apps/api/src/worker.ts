import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { REDACT } from './logging.js';
import { ObserveInstrument } from './observe.js';
import { WorkerModule } from './worker.module.js';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule, {
    instrument: ObserveInstrument,
    logger: new ConsoleLogger({
      json: process.env.NODE_ENV === 'production',
      logLevels: ['log', 'warn', 'error', 'fatal'],
      redact: REDACT,
    }),
  });
  // SIGTERM: stop taking jobs, let active ones finish (BullMQ workers close in onModuleDestroy).
  app.enableShutdownHooks();
  await app.init();
}
await bootstrap();
