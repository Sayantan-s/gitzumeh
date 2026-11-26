import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { map, type Observable } from 'rxjs';
import { Page } from './pagination.js';
import { RAW_RESPONSE } from './raw-response.decorator.js';

/** Wraps successful responses as `{ data, meta: { requestId, nextCursor, hasMore } }`. */
@Injectable()
export class EnvelopeInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const raw = this.reflector.getAllAndOverride<boolean>(RAW_RESPONSE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (raw) return next.handle();
    const req = context.switchToHttp().getRequest<Request>();
    return next.handle().pipe(
      map((value: unknown) => {
        if (value === undefined) return undefined; // 204
        const requestId = req.requestId ?? null;
        if (value instanceof Page) {
          return {
            data: value.items,
            meta: {
              requestId,
              nextCursor: value.nextCursor,
              hasMore: value.hasMore,
            },
          };
        }
        return {
          data: value,
          meta: { requestId, nextCursor: null, hasMore: false },
        };
      }),
    );
  }
}
