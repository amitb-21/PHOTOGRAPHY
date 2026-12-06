import type { Context } from 'hono';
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
    res: c.json(errorBody('invalid_request', `${where}${issue?.message ?? 'Invalid request'}`), 400),
  };
}
