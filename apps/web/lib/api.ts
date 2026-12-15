/** Thin client for the DevTrack REST API (`/api/v1`, `{ data, meta }` envelopes). */

export interface Meta {
  requestId: string | null;
  nextCursor: string | null;
  hasMore: boolean;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;

function withQuery(path: string, query?: Query) {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
  }
  const s = params.toString();
  return s ? `${path}?${s}` : path;
}

export async function request<T>(
  path: string,
  init: { method?: string; body?: unknown; query?: Query } = {},
): Promise<{ data: T; meta: Meta }> {
  const res = await fetch(withQuery(`/api/v1${path}`, init.query), {
    method: init.method ?? "GET",
    credentials: "include",
    headers: init.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (res.status === 204) return { data: undefined as T, meta: emptyMeta };
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const e = json?.error;
    throw new ApiError(
      res.status,
      e?.code ?? "INTERNAL_ERROR",
      e?.message ?? (res.status === 502 || res.status === 503 || res.status === 504
        ? "The API isn't reachable. Is it running on :3002?"
        : "Something went wrong."),
      e?.details,
    );
  }
  return json as { data: T; meta: Meta };
}

const emptyMeta: Meta = { requestId: null, nextCursor: null, hasMore: false };

export const api = {
  get: <T>(path: string, query?: Query) => request<T>(path, { query }).then((r) => r.data),
  page: <T>(path: string, query?: Query) => request<T[]>(path, { query }),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: "POST", body: body ?? {} }).then((r) => r.data),
  patch: <T>(path: string, body: unknown) => request<T>(path, { method: "PATCH", body }).then((r) => r.data),
  put: <T>(path: string, body: unknown) => request<T>(path, { method: "PUT", body }).then((r) => r.data),
  del: (path: string) => request<void>(path, { method: "DELETE" }).then(() => undefined),
};

export function errorMessage(error: unknown) {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong.";
}
