/** All SQL for the site-rebuild bookkeeping (columns `last_rebuild_at`, `rebuild_pending` on `settings`). */
export function createRebuildRepository(db: D1Database) {
  return {
    /** One conditional UPDATE: only one of two simultaneous saves wins the claim. */
    async claimIfDue(nowIso: string, cutoffIso: string): Promise<boolean> {
      const r = await db
        .prepare(
          'UPDATE settings SET last_rebuild_at = ?, rebuild_pending = 0 WHERE id = 1 AND (last_rebuild_at IS NULL OR last_rebuild_at < ?)',
        )
        .bind(nowIso, cutoffIso)
        .run();
      return Boolean(r.meta.changes);
    },
    async markPending(): Promise<void> {
      await db.prepare('UPDATE settings SET rebuild_pending = 1 WHERE id = 1').run();
    },
    async claimPending(nowIso: string): Promise<boolean> {
      const r = await db
        .prepare(
          'UPDATE settings SET rebuild_pending = 0, last_rebuild_at = ? WHERE id = 1 AND rebuild_pending = 1',
        )
        .bind(nowIso)
        .run();
      return Boolean(r.meta.changes);
    },
    async stamp(nowIso: string): Promise<void> {
      await db
        .prepare('UPDATE settings SET last_rebuild_at = ?, rebuild_pending = 0 WHERE id = 1')
        .bind(nowIso)
        .run();
    },
    async state(): Promise<{ pending: boolean; lastRebuildAt: string | null }> {
      const s = await db
        .prepare(
          'SELECT rebuild_pending AS pending, last_rebuild_at AS lastRebuildAt FROM settings WHERE id = 1',
        )
        .first<{ pending: number; lastRebuildAt: string | null }>();
      return { pending: s?.pending === 1, lastRebuildAt: s?.lastRebuildAt ?? null };
    },
  };
}
export type RebuildRepository = ReturnType<typeof createRebuildRepository>;
