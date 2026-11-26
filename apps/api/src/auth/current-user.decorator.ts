import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { AppException, ErrorCode } from '../common/error-codes.js';
import { HttpStatus } from '@nestjs/common';

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => {
    const user = ctx.switchToHttp().getRequest<Request>().user;
    if (!user)
      throw new AppException(
        ErrorCode.AUTH_REQUIRED,
        'Authentication is required.',
        HttpStatus.UNAUTHORIZED,
      );
    return user;
  },
);

export const CurrentMembership = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => {
    const membership = ctx.switchToHttp().getRequest<Request>().membership;
    if (!membership)
      throw new Error('CurrentMembership used on a route without :workspaceId');
    return membership;
  },
);

export const CurrentSession = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => {
    return ctx.switchToHttp().getRequest<Request>().authSession ?? null;
  },
);
