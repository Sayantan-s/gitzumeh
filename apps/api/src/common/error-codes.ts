import { HttpException, HttpStatus } from '@nestjs/common';

/** Stable error codes from api-contracts.md §17. Clients branch on these, not on messages. */
export const ErrorCode = {
  AUTH_REQUIRED: 'AUTH_REQUIRED',
  ACCESS_DENIED: 'ACCESS_DENIED',
  WORKSPACE_NOT_FOUND: 'WORKSPACE_NOT_FOUND',
  RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  CONFLICT: 'CONFLICT',
  INVALID_STATE_TRANSITION: 'INVALID_STATE_TRANSITION',
  GITHUB_REAUTH_REQUIRED: 'GITHUB_REAUTH_REQUIRED',
  GITHUB_PERMISSION_DENIED: 'GITHUB_PERMISSION_DENIED',
  GITHUB_RATE_LIMITED: 'GITHUB_RATE_LIMITED',
  SYNC_ALREADY_RUNNING: 'SYNC_ALREADY_RUNNING',
  CONSENT_REQUIRED: 'CONSENT_REQUIRED',
  REPOSITORY_AI_DISABLED: 'REPOSITORY_AI_DISABLED',
  ANALYSIS_IN_PROGRESS: 'ANALYSIS_IN_PROGRESS',
  USAGE_LIMIT_EXCEEDED: 'USAGE_LIMIT_EXCEEDED',
  DEPENDENCY_UNAVAILABLE: 'DEPENDENCY_UNAVAILABLE',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/** An HttpException that carries a stable code (and optional safe details). */
export class AppException extends HttpException {
  constructor(
    readonly code: ErrorCode,
    message: string,
    status: HttpStatus,
    readonly details?: Record<string, unknown>,
  ) {
    super({ code, message, details }, status);
  }
}

export const notFound = (message = 'Resource not found.') =>
  new AppException(ErrorCode.RESOURCE_NOT_FOUND, message, HttpStatus.NOT_FOUND);

export const workspaceNotFound = () =>
  new AppException(
    ErrorCode.WORKSPACE_NOT_FOUND,
    'Workspace not found.',
    HttpStatus.NOT_FOUND,
  );

export const conflict = (
  message: string,
  code: ErrorCode = ErrorCode.CONFLICT,
  details?: Record<string, unknown>,
) => new AppException(code, message, HttpStatus.CONFLICT, details);

export const invalidState = (message: string) =>
  new AppException(
    ErrorCode.INVALID_STATE_TRANSITION,
    message,
    HttpStatus.CONFLICT,
  );

export const forbidden = (
  message = 'You do not have permission to perform this action.',
  code: ErrorCode = ErrorCode.ACCESS_DENIED,
) => new AppException(code, message, HttpStatus.FORBIDDEN);

export const badRequest = (
  message: string,
  details?: Record<string, unknown>,
) =>
  new AppException(
    ErrorCode.VALIDATION_ERROR,
    message,
    HttpStatus.BAD_REQUEST,
    details,
  );

export const dependencyUnavailable = (message: string) =>
  new AppException(
    ErrorCode.DEPENDENCY_UNAVAILABLE,
    message,
    HttpStatus.SERVICE_UNAVAILABLE,
  );
