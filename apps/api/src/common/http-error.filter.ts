import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { prismaErrorCode } from '../database/prisma-errors.js';
import { AppException, ErrorCode } from './error-codes.js';

const STATUS_CODES: Partial<Record<number, ErrorCode>> = {
  400: ErrorCode.VALIDATION_ERROR,
  401: ErrorCode.AUTH_REQUIRED,
  403: ErrorCode.ACCESS_DENIED,
  404: ErrorCode.RESOURCE_NOT_FOUND,
  409: ErrorCode.CONFLICT,
  413: ErrorCode.VALIDATION_ERROR,
  415: ErrorCode.VALIDATION_ERROR,
  422: ErrorCode.VALIDATION_ERROR,
  429: ErrorCode.RATE_LIMITED,
  503: ErrorCode.DEPENDENCY_UNAVAILABLE,
};

const SAFE_MESSAGES: Partial<Record<ErrorCode, string>> = {
  AUTH_REQUIRED: 'Authentication is required.',
  ACCESS_DENIED: 'You do not have permission to perform this action.',
  RATE_LIMITED: 'Too many requests. Try again later.',
};

/**
 * Renders every error as api-contracts.md's envelope:
 * `{ error: { code, message, details, requestId } }`. Unknown errors are logged once
 * here and answered with a generic 500, never a stack trace or provider detail.
 */
@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() !== 'http') throw exception;
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    const requestId = req.requestId ?? null;
    const { status, code, message, details } = this.describe(exception, req);
    if (res.headersSent) return;
    res
      .status(status)
      .json({ error: { code, message, details: details ?? {}, requestId } });
  }

  private describe(exception: unknown, req: Request) {
    if (exception instanceof AppException) {
      return {
        status: exception.getStatus(),
        code: exception.code,
        message: exception.message,
        details: exception.details,
      };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const obj =
        typeof body === 'object' && body !== null
          ? (body as Record<string, unknown>)
          : {};
      const rawMessage = typeof body === 'string' ? body : obj.message;
      const messages = Array.isArray(rawMessage)
        ? rawMessage.map(String)
        : undefined;
      // Packages (idempotency) put their own stable code in the body; keep it.
      const ownCode =
        typeof obj.code === 'string' && /^[A-Z_]+$/.test(obj.code)
          ? obj.code
          : undefined;
      const code = (ownCode ??
        STATUS_CODES[status] ??
        (status >= 500
          ? ErrorCode.INTERNAL_ERROR
          : ErrorCode.VALIDATION_ERROR)) as ErrorCode;
      if (status >= 500)
        this.logger.error('HTTP exception', {
          status,
          path: req.path,
          error: exception.message,
        });
      const message = messages
        ? 'The request is invalid.'
        : (SAFE_MESSAGES[code as ErrorCode] ??
          (typeof rawMessage === 'string' ? rawMessage : exception.message));
      return {
        status,
        code,
        message,
        details: messages ? { issues: messages } : undefined,
      };
    }
    const prismaCode = prismaErrorCode(exception);
    if (prismaCode === 'P2002') {
      return {
        status: HttpStatus.CONFLICT,
        code: ErrorCode.CONFLICT,
        message: 'The resource already exists.',
        details: undefined,
      };
    }
    if (prismaCode === 'P2025') {
      return {
        status: HttpStatus.NOT_FOUND,
        code: ErrorCode.RESOURCE_NOT_FOUND,
        message: 'Resource not found.',
        details: undefined,
      };
    }
    this.logger.error('Unhandled error', {
      path: req.path,
      error:
        exception instanceof Error
          ? {
              name: exception.name,
              message: exception.message,
              stack: exception.stack,
            }
          : String(exception),
    });
    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: ErrorCode.INTERNAL_ERROR,
      message: 'An unexpected error occurred.',
      details: undefined,
    };
  }
}
