/** SQL for `sort_order` on the whitelisted tables. Table names come from the Zod enum, never from request text. */
export type OrderedTable =
  'categories' | 'stories' | 'photos' | 'videos' | 'testimonials' | 'tiers' | 'packages' | 'addons';

export function createOrderingRepository(db: D1Database) {
  return {
    async countExisting(table: OrderedTable, ids: string[]): Promise<number> {
      let found = 0;
      for (let i = 0; i < ids.length; i += 90) {
        const chunk = ids.slice(i, i + 90);
        const r = await db
          .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE id IN (${chunk.map(() => '?').join(',')})`)
          .bind(...chunk)
          .first<{ n: number }>();
        found += r?.n ?? 0;
      }
      return found;
    },
    async apply(table: OrderedTable, ids: string[]): Promise<void> {
      await db.batch(
        ids.map((id, i) => db.prepare(`UPDATE ${table} SET sort_order = ? WHERE id = ?`).bind(i, id)),
      );
    },
  };
}
export type OrderingRepository = ReturnType<typeof createOrderingRepository>;
