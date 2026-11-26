import { z } from 'zod';
import { badRequest } from './error-codes.js';

export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().max(512).optional(),
});
export type Pagination = z.infer<typeof paginationSchema>;

/** A page of results; the envelope interceptor moves `nextCursor` into `meta`. */
export class Page<T> {
  constructor(
    readonly items: T[],
    readonly nextCursor: string | null,
  ) {}

  get hasMore() {
    return this.nextCursor !== null;
  }

  map<U>(fn: (item: T) => U): Page<U> {
    return new Page(this.items.map(fn), this.nextCursor);
  }
}

/** Opaque keyset cursor over (sortValue, id). */
export function encodeCursor(
  sortValue: string | number | Date | null,
  id: string,
): string {
  const v = sortValue instanceof Date ? sortValue.toISOString() : sortValue;
  return Buffer.from(JSON.stringify([v, id])).toString('base64url');
}

export function decodeCursor(
  cursor: string | undefined,
): { value: string | number | null; id: string } | undefined {
  if (!cursor) return undefined;
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(cursor, 'base64url').toString('utf8'),
    );
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[1] === 'string'
    ) {
      return { value: parsed[0] as string | number | null, id: parsed[1] };
    }
  } catch {
    /* fall through */
  }
  throw badRequest('Invalid cursor.');
}

/**
 * Builds a page from `limit + 1` rows fetched in order. The extra row only
 * signals that another page exists.
 */
export function toPage<T extends { id: string }>(
  rows: T[],
  limit: number,
  sortKey?: (row: T) => string | number | Date | null,
): Page<T> {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  const next =
    rows.length > limit && last
      ? encodeCursor(sortKey ? sortKey(last) : null, last.id)
      : null;
  return new Page(items, next);
}

/** Simple id-ordered cursor pagination args for Prisma (`orderBy: { id: 'asc' }`). */
export function idCursorArgs(p: Pagination) {
  const c = decodeCursor(p.cursor);
  return { take: p.limit + 1, ...(c ? { cursor: { id: c.id }, skip: 1 } : {}) };
}
