import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { AppException, ErrorCode } from '../common/error-codes.js';
import { BETTER_AUTH, type BetterAuth } from './better-auth.js';
import { PUBLIC_ROUTE } from './public.decorator.js';

/**
 * Global guard: resolves the Better Auth session from the request's cookies on every
 * request (so a revoked session or deleted user takes effect immediately) and puts
 * the trusted identity on `request.user`. Client-supplied user ids are never used.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(BETTER_AUTH) private readonly auth: BetterAuth,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<Request>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, [
      context.getHandler(),
      context.getClass(),
    ]);

    const result = await this.auth.api
      .getSession({ headers: fromNodeHeaders(req.headers) })
      .catch(() => null);
    if (result?.user && result.session) {
      req.user = {
        id: result.user.id,
        email: result.user.email,
        name: result.user.name,
        emailVerified: result.user.emailVerified,
      };
      req.authSession = {
        id: result.session.id,
        expiresAt: new Date(result.session.expiresAt),
      };
      return true;
    }
    req.user = null;
    req.authSession = null;
    if (isPublic) return true;
    throw new AppException(
      ErrorCode.AUTH_REQUIRED,
      'Authentication is required.',
      HttpStatus.UNAUTHORIZED,
    );
  }
}
