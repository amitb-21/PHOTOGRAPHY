/**
 * How much of the free 10 GB is used. Gallery photos are counted from the database; portfolio photos and payment
 * screenshots are measured from their buckets, which is slower, so that figure is kept and refreshed now and then.
 */
import { ApiError } from './http';

export const STORAGE_TOTAL = 10_000_000_000;
/** Above this, new uploads are refused (DECISIONS #49). Nothing is ever deleted to make room. */
export const STORAGE_LIMIT = STORAGE_TOTAL * 0.9;

const LIST_PAGES = 30; // 30,000 objects a bucket

async function bucketBytes(bucket: R2Bucket) {
  let bytes = 0;
  let cursor: string | undefined;
  for (let page = 0; page < LIST_PAGES; page++) {
    const res = await bucket.list({ cursor, limit: 1000 });
    for (const o of res.objects) bytes += o.size;
    if (!res.truncated) break;
    cursor = res.cursor;
  }
  return bytes;
}

const GALLERY_SUM = '(SELECT COALESCE(SUM(bytes), 0) FROM gallery_photos)';

export function createStorageUsage(db: D1Database, others: R2Bucket[]) {
  const stored = async () =>
    (await db
      .prepare(
        'SELECT gallery_bytes AS gallery, other_bytes AS other, warned_at AS warnedAt FROM storage_state',
      )
      .first<{ gallery: number; other: number; warnedAt: string | null }>())!;

  const used = async () => {
    const s = await stored();
    return s.gallery + s.other;
  };

  return {
    stored,
    used,
    /** The gallery figure only: one query. */
    async countGalleries() {
      await db.prepare(`UPDATE storage_state SET gallery_bytes = ${GALLERY_SUM}`).run();
    },
    /** Everything, buckets included (hourly, and when the owner looks). */
    async measure() {
      let other = 0;
      for (const bucket of others) other += await bucketBytes(bucket);
      await db
        .prepare(`UPDATE storage_state SET gallery_bytes = ${GALLERY_SUM}, other_bytes = ?`)
        .bind(other)
        .run();
      return used();
    },
    async warned(at: string | null) {
      await db.prepare('UPDATE storage_state SET warned_at = ?').bind(at).run();
    },
    async refuseWhenFull() {
      if ((await used()) >= STORAGE_LIMIT)
        throw new ApiError(
          409,
          'COMMON_STORAGE_FULL',
          'Storage is almost full (over 90% of 10 GB). Delete a finished photo gallery, then upload again.',
        );
    },
  };
}
export type StorageUsage = ReturnType<typeof createStorageUsage>;
