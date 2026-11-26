/**
 * github-integration.md §13: every failure is classified so workers know whether
 * to retry, pause, mark the account for reauthorization, or record a partial result.
 */
export type GitHubFailureKind =
  | 'AUTH' // token invalid or revoked: reauthorization required
  | 'PERMISSION' // the identity can't access this resource
  | 'NOT_FOUND' // deleted, renamed or inaccessible; don't guess which
  | 'RATE_LIMITED' // primary or secondary limit: retry after `retryAt`
  | 'TRANSIENT' // network or 5xx: retry with backoff
  | 'INVALID'; // unexpected payload: dead-letter

export class GitHubError extends Error {
  constructor(
    readonly kind: GitHubFailureKind,
    message: string,
    readonly status?: number,
    readonly retryAt?: Date,
  ) {
    super(message);
    this.name = 'GitHubError';
  }

  get retryable() {
    return this.kind === 'RATE_LIMITED' || this.kind === 'TRANSIENT';
  }

  /** Sanitized code for persistence: no URLs, tokens or response bodies. */
  get code() {
    return `GITHUB_${this.kind}${this.status ? `_${this.status}` : ''}`;
  }
}

interface ErrorLike {
  status?: number;
  message?: string;
  code?: string;
  response?: {
    headers?: Record<string, string | number | undefined>;
    data?: unknown;
  };
}

const header = (e: ErrorLike, name: string) => {
  const v = e.response?.headers?.[name];
  return v === undefined ? undefined : String(v);
};

/** Retry time from GitHub's headers: `retry-after` (seconds) or `x-ratelimit-reset` (epoch seconds). */
export function retryAtFrom(
  headers: Record<string, string | number | undefined> | undefined,
  now = Date.now(),
): Date | undefined {
  if (!headers) return undefined;
  const retryAfter = headers['retry-after'];
  if (retryAfter !== undefined && !Number.isNaN(Number(retryAfter)))
    return new Date(now + Number(retryAfter) * 1000);
  const reset = headers['x-ratelimit-reset'];
  if (reset !== undefined && !Number.isNaN(Number(reset)))
    return new Date(Number(reset) * 1000);
  return undefined;
}

export function classifyGitHubError(
  error: unknown,
  now = Date.now(),
): GitHubError {
  if (error instanceof GitHubError) return error;
  const e = (error ?? {}) as ErrorLike;
  const status = typeof e.status === 'number' ? e.status : undefined;
  const message =
    typeof e.message === 'string'
      ? e.message.slice(0, 200)
      : 'GitHub request failed';

  if (status === 401)
    return new GitHubError('AUTH', 'GitHub rejected the credential', 401);
  if (status === 403 || status === 429) {
    const remaining = header(e, 'x-ratelimit-remaining');
    const secondary = /secondary rate limit|abuse/i.test(message);
    if (
      status === 429 ||
      remaining === '0' ||
      secondary ||
      header(e, 'retry-after')
    ) {
      const retryAt =
        retryAtFrom(e.response?.headers, now) ??
        new Date(now + (secondary ? 60_000 : 15 * 60_000));
      return new GitHubError(
        'RATE_LIMITED',
        secondary ? 'GitHub secondary rate limit' : 'GitHub rate limit',
        status,
        retryAt,
      );
    }
    return new GitHubError(
      'PERMISSION',
      'GitHub denied access to the resource',
      403,
    );
  }
  if (status === 404 || status === 410)
    return new GitHubError(
      'NOT_FOUND',
      'GitHub resource not found or inaccessible',
      status,
    );
  if (status === 422 || status === 400)
    return new GitHubError('INVALID', 'GitHub rejected the request', status);
  if (status !== undefined && status >= 500)
    return new GitHubError('TRANSIENT', 'GitHub server error', status);
  if (status === undefined)
    return new GitHubError(
      'TRANSIENT',
      `GitHub network error: ${e.code ?? 'unknown'}`,
    );
  return new GitHubError('INVALID', message, status);
}
