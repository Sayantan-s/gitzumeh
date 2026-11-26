import {
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
  type RawBodyRequest,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request } from 'express';
import { Public } from '../auth/public.decorator.js';
import {
  AppException,
  badRequest,
  dependencyUnavailable,
  ErrorCode,
} from '../common/error-codes.js';
import { RawResponse } from '../common/raw-response.decorator.js';
import { AppConfig } from '../config/app-config.service.js';
import { HttpStatus } from '@nestjs/common';
import { verifyGitHubSignature } from './signature.js';
import { WebhooksService } from './webhooks.service.js';

const DELIVERY_ID = /^[\w-]{1,100}$/;
const EVENT_NAME = /^[a-z_]{1,64}$/;

/** Public route: authenticated by HMAC signature, not by session. */
@ApiExcludeController()
@Public()
@SkipThrottle()
@RawResponse()
@Controller('webhooks')
export class WebhooksController {
  constructor(
    private readonly webhooks: WebhooksService,
    private readonly config: AppConfig,
  ) {}

  @Post('github')
  @HttpCode(202)
  async github(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-hub-signature-256') signature: string | undefined,
    @Headers('x-github-delivery') deliveryId: string | undefined,
    @Headers('x-github-event') eventName: string | undefined,
  ) {
    const secret = this.config.github.webhookSecret;
    if (!secret)
      throw dependencyUnavailable('GitHub webhooks are not configured.');
    if (!req.is('application/json'))
      throw new AppException(
        ErrorCode.VALIDATION_ERROR,
        'Unsupported content type.',
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      );
    if (
      !req.rawBody ||
      !verifyGitHubSignature(secret, req.rawBody, signature)
    ) {
      throw new AppException(
        ErrorCode.AUTH_REQUIRED,
        'Invalid signature.',
        HttpStatus.UNAUTHORIZED,
      );
    }
    if (
      !deliveryId ||
      !DELIVERY_ID.test(deliveryId) ||
      !eventName ||
      !EVENT_NAME.test(eventName)
    )
      throw badRequest('Missing GitHub delivery headers.');
    const payload =
      typeof req.body === 'object' && req.body !== null
        ? (req.body as Record<string, unknown>)
        : {};
    const result = await this.webhooks.accept(
      deliveryId,
      eventName,
      req.rawBody,
      payload,
    );
    return { received: true, result };
  }
}
