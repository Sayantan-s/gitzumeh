import {
  RequestMethod,
  StandardSchemaValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { toNodeHandler } from 'better-auth/node';
import helmet from 'helmet';
import { BETTER_AUTH, type BetterAuth } from './auth/better-auth.js';
import { requestIdMiddleware } from './common/request-context.js';
import { AppConfig } from './config/app-config.service.js';

/**
 * Everything main.ts configures, shared with e2e tests so they run the same stack.
 * The app must be created with `{ bodyParser: false, rawBody: true }`: Better Auth
 * reads its own request bodies, so it's mounted before the JSON parser.
 */
export function configureApp(app: INestApplication) {
  const express = app as NestExpressApplication;
  const config = app.get(AppConfig);
  const auth = app.get<BetterAuth>(BETTER_AUTH);

  express.set('trust proxy', 1);
  express.set('query parser', 'simple');
  app.use(requestIdMiddleware);
  app.use(helmet());
  app.enableCors({
    origin: config.get('WEB_ORIGIN'),
    credentials: true,
    allowedHeaders: ['Content-Type', 'Idempotency-Key', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id', 'Retry-After'],
  });

  // Better Auth owns /api/auth/*; NestJS never duplicates these endpoints.
  express
    .getHttpAdapter()
    .getInstance()
    .all('/api/auth/{*path}', toNodeHandler(auth));

  express.useBodyParser('json', { limit: '1mb', type: ['application/json'] });

  app.setGlobalPrefix('api/v1', {
    exclude: [
      { path: 'health/{*path}', method: RequestMethod.ALL },
      { path: 'webhooks/{*path}', method: RequestMethod.ALL },
    ],
  });
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.enableShutdownHooks();

  const document = () =>
    SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('DevTrack API')
        .setVersion('1.0')
        .addCookieAuth('better-auth.session_token')
        .build(),
    );
  SwaggerModule.setup('docs', app, document, { jsonDocumentUrl: 'docs-json' });
  return app;
}
