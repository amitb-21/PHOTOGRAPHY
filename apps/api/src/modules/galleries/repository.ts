/** Reads and writes for photo galleries. */
export interface GalleryRow {
  id: string;
  bookingId: string;
  pinEnc: string;
  pinVersion: number;
  selectionLimit: number | null;
  extraPrice: number;
  downloads: number;
  status: string;
  submittedAt: string | null;
  createdAt: string;
  code: string;
  customerName: string;
  photos: number;
  selected: number;
}

const SELECT = `
  SELECT g.id, g.booking_id AS bookingId, g.pin_enc AS pinEnc, g.pin_version AS pinVersion,
         g.selection_limit AS selectionLimit, g.extra_price AS extraPrice, g.downloads, g.status,
         g.submitted_at AS submittedAt, g.created_at AS createdAt, b.code, b.customer_name AS customerName,
         (SELECT COUNT(*) FROM gallery_photos p WHERE p.gallery_id = g.id AND p.status = 'ready') AS photos,
         (SELECT COUNT(*) FROM selections s WHERE s.gallery_id = g.id) AS selected
  FROM galleries g JOIN bookings b ON b.id = g.booking_id`;

export function createGalleriesRepository(db: D1Database) {
  return {
    booking: (id: string) =>
      db
        .prepare('SELECT id, status FROM bookings WHERE id = ?')
        .bind(id)
        .first<{ id: string; status: string }>(),

    byId: (id: string) => db.prepare(`${SELECT} WHERE g.id = ?`).bind(id).first<GalleryRow>(),

    async list(bookingId?: string) {
      const q = bookingId
        ? db.prepare(`${SELECT} WHERE g.booking_id = ? ORDER BY g.created_at DESC`).bind(bookingId)
        : db.prepare(`${SELECT} ORDER BY g.created_at DESC LIMIT 100`);
      return (await q.all<GalleryRow>()).results;
    },

    /** False when the booking already has a live gallery (the partial unique index decides, so no race). */
    async insert(g: {
      id: string;
      bookingId: string;
      pinEnc: string;
      selectionLimit: number | null;
      extraPrice: number;
      downloads: boolean;
    }) {
      const res = await db
        .prepare(
          `INSERT INTO galleries (id, booking_id, pin_enc, selection_limit, extra_price, downloads)
           VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        )
        .bind(g.id, g.bookingId, g.pinEnc, g.selectionLimit, g.extraPrice, g.downloads ? 1 : 0)
        .run();
      return res.meta.changes === 1;
    },

    async update(g: {
      id: string;
      pinEnc: string;
      pinVersion: number;
      selectionLimit: number | null;
      extraPrice: number;
      downloads: boolean;
      now: Date;
    }) {
      await db
        .prepare(
          `UPDATE galleries SET pin_enc = ?, pin_version = ?, selection_limit = ?, extra_price = ?, downloads = ?,
             updated_at = ? WHERE id = ?`,
        )
        .bind(
          g.pinEnc,
          g.pinVersion,
          g.selectionLimit,
          g.extraPrice,
          g.downloads ? 1 : 0,
          g.now.toISOString(),
          g.id,
        )
        .run();
    },
  };
}
export type GalleriesRepository = ReturnType<typeof createGalleriesRepository>;
