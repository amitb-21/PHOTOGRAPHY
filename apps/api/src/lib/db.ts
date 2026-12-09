/** Next sort_order = max + 1 within an optional scope. Table and column names are code constants, never user input. */
export async function nextSort(
  env: { DB: D1Database },
  table: 'categories' | 'stories' | 'photos' | 'videos' | 'testimonials' | 'tiers' | 'packages' | 'addons',
  where = '1=1',
  ...binds: unknown[]
) {
  const r = await env.DB.prepare(`SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM ${table} WHERE ${where}`)
    .bind(...binds)
    .first<{ n: number }>();
  return r?.n ?? 0;
}

export const flag = (v: boolean | undefined | null) => (v ? 1 : 0);
