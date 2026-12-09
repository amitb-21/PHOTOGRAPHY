import type { Context, MiddlewareHandler } from 'hono';
import type { ZodType, z } from 'zod';

export const errorBody = (code: string, message: string) => ({ error: { code, message } });

export type Parsed<T> = { ok: true; data: T } | { ok: false; res: Response };

/** Parse and validate a JSON body; on failure returns a ready 400 response. */
export async function readJson<S extends ZodType>(c: Context, schema: S): Promise<Parsed<z.infer<S>>> {
  const raw = await c.req.json().catch(() => undefined);
  const r = schema.safeParse(raw);
  if (r.success) return { ok: true, data: r.data };
  const issue = r.error.issues[0];
  const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
  return {
    ok: false,
    res: c.json(errorBody('COMMON_INVALID_REQUEST', `${where}${issue?.message ?? 'Invalid request'}`), 400),
  };
}

/**
 * A failure the caller should see as an HTTP answer. Services throw it; `app.onError` turns it into
 * `{ error: { code, message }, ...extra }`. Codes are UPPER_SNAKE and start with the module's name
 * (PORTFOLIO_SLUG_TAKEN, AUTH_LOCKED…); the few shared ones start with COMMON_. See docs/PROJECT_MAP.md → Error codes.
 */
export class ApiError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 411 | 413 | 415 | 429 | 500 | 502,
    readonly code: string,
    message: string,
    /** Extra top-level fields on the JSON answer (for example the dates in a capacity warning). */
    readonly extra: Record<string, unknown> = {},
    /** Extra response headers (Retry-After). */
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

/** Parse and validate a JSON body; throws a 400 `COMMON_INVALID_REQUEST` the caller never has to handle. */
export async function parseBody<S extends ZodType>(c: Context, schema: S): Promise<z.infer<S>> {
  const parsed = await readJson(c, schema);
  if (parsed.ok) return parsed.data;
  const body = (await parsed.res.json()) as { error: { message: string } };
  throw new ApiError(400, 'COMMON_INVALID_REQUEST', body.error.message);
}

/**
 * Browsers may reuse a public response for 60 s. The Astro build sends `Cache-Control: no-cache` and then
 * always gets `no-store`, so a build can never bake in stale content.
 */
export const publicCache: MiddlewareHandler = async (c, next) => {
  await next();
  if (c.res.status !== 200) return;
  const wantsFresh =
    /no-cache|no-store/i.test(c.req.header('Cache-Control') ?? '') || c.req.header('Pragma') === 'no-cache';
  c.res.headers.set('Cache-Control', wantsFresh ? 'no-store' : 'public, max-age=60');
};
