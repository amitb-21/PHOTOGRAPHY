/** Reads and writes for photo galleries. */
export interface GalleryRow {
  id: string;
  bookingId: string;
  pinEnc: string;
  pinVersion: number;
  selectionLimit: number | null;
  extraPrice: number;
  /** Paise of extra photos already in the booking's total. */
  extraCharged: number;
  downloads: number;
  status: string;
  submittedAt: string | null;
  deliveryUrl: string | null;
  deliveredAt: string | null;
  createdAt: string;
  code: string;
  customerName: string;
  customerEmail: string;
  phone: string;
  photos: number;
  selected: number;
  /** Epoch ms, from the PIN counter; may be in the past. */
  lockedUntil: number | null;
}

const SELECT = `
  SELECT g.id, g.booking_id AS bookingId, g.pin_enc AS pinEnc, g.pin_version AS pinVersion,
         g.selection_limit AS selectionLimit, g.extra_price AS extraPrice, g.extra_charged AS extraCharged, g.downloads, g.status,
         g.submitted_at AS submittedAt, g.delivery_url AS deliveryUrl, g.delivered_at AS deliveredAt,
         g.created_at AS createdAt, b.code, b.customer_name AS customerName,
         b.customer_email AS customerEmail, c.phone,
         (SELECT COUNT(*) FROM gallery_photos p WHERE p.gallery_id = g.id AND p.status = 'ready') AS photos,
         (SELECT COUNT(*) FROM selections s WHERE s.gallery_id = g.id) AS selected,
         (SELECT locked_until FROM rate_windows WHERE key = 'pins:' || g.id) AS lockedUntil
  FROM galleries g JOIN bookings b ON b.id = g.booking_id JOIN customers c ON c.id = b.customer_id`;

export function createGalleriesRepository(db: D1Database) {
  return {
    booking: (id: string) =>
      db
        .prepare('SELECT id, status FROM bookings WHERE id = ?')
        .bind(id)
        .first<{ id: string; status: string }>(),

    studioName: async () =>
      (await db.prepare('SELECT studio_name AS name FROM settings WHERE id = 1').first<{ name: string }>())
        ?.name ?? 'The studio',

    /** Every ready photo, as one JSON array made by the database (light on the Worker's CPU). */
    async photosJson(galleryId: string) {
      const row = await db
        .prepare(
          `SELECT json_group_array(json_object('id', p.id, 'key', p.object_key, 'name', p.path, 'w', p.width,
                    'h', p.height, 'on', s.photo_id IS NOT NULL)) AS json
           FROM gallery_photos p LEFT JOIN selections s ON s.photo_id = p.id
           WHERE p.gallery_id = ? AND p.status = 'ready'`,
        )
        .bind(galleryId)
        .first<{ json: string }>();
      return row!.json;
    },

    /** Both statements do nothing unless the gallery is still open, so a save cannot slip in after a submit. */
    async select(galleryId: string, add: string[], remove: string[]) {
      const open = "EXISTS (SELECT 1 FROM galleries WHERE id = ?1 AND status = 'open')";
      const [, , total] = await db.batch<{ n: number }>([
        db
          .prepare(
            `INSERT INTO selections (photo_id, gallery_id)
             SELECT id, gallery_id FROM gallery_photos
             WHERE gallery_id = ?1 AND status = 'ready' AND id IN (SELECT value FROM json_each(?2)) AND ${open}
             ON CONFLICT (photo_id) DO NOTHING`,
          )
          .bind(galleryId, JSON.stringify(add)),
        db
          .prepare(
            `DELETE FROM selections
             WHERE gallery_id = ?1 AND photo_id IN (SELECT value FROM json_each(?2)) AND ${open}`,
          )
          .bind(galleryId, JSON.stringify(remove)),
        db.prepare('SELECT COUNT(*) AS n FROM selections WHERE gallery_id = ?').bind(galleryId),
      ]);
      return total!.results[0]!.n;
    },

    /**
     * Locks the gallery only if everything is still as the customer saw it: the same picks, the same limit and price,
     * the same booking total. `then` runs in the same transaction and must check `changes()`.
     */
    async submit(
      s: {
        id: string;
        ids: string[];
        selectionLimit: number | null;
        extraPrice: number;
        chargedBefore: number;
        charged: number;
        total: number;
        now: Date;
      },
      then: D1PreparedStatement[],
    ) {
      const lock = db
        .prepare(
          `UPDATE galleries SET status = 'submitted', submitted_at = ?2, updated_at = ?2, extra_charged = ?3
           WHERE id = ?1 AND status = 'open' AND selection_limit IS ?4 AND extra_price = ?5 AND extra_charged = ?6
             AND (SELECT COALESCE(final_total, estimate_total) FROM bookings WHERE id = galleries.booking_id) = ?7
             AND (SELECT COUNT(*) FROM selections WHERE gallery_id = ?1) = ?8
             AND (SELECT COUNT(*) FROM selections
                  WHERE gallery_id = ?1 AND photo_id IN (SELECT value FROM json_each(?9))) = ?8`,
        )
        .bind(
          s.id,
          s.now.toISOString(),
          s.charged,
          s.selectionLimit,
          s.extraPrice,
          s.chargedBefore,
          s.total,
          s.ids.length,
          JSON.stringify(s.ids),
        );
      const [locked] = await db.batch([lock, ...then]);
      return locked!.meta.changes === 1;
    },

    /** Moves a sent gallery's charge; `then` runs in the same transaction and must check `changes()`. */
    async rebill(id: string, before: number, after: number, then: D1PreparedStatement[]) {
      const move = db
        .prepare(
          "UPDATE galleries SET extra_charged = ?3 WHERE id = ?1 AND status = 'submitted' AND extra_charged = ?2",
        )
        .bind(id, before, after);
      const [moved] = await db.batch([move, ...then]);
      return moved!.meta.changes === 1;
    },

    /** The picked photos in folder order, for the owner. */
    async picks(galleryId: string) {
      const q = db.prepare(
        `SELECT p.id, p.path, p.object_key AS key, s.print_size AS printSize, s.quantity
         FROM selections s JOIN gallery_photos p ON p.id = s.photo_id WHERE s.gallery_id = ? ORDER BY p.path_key`,
      );
      return (
        await q
          .bind(galleryId)
          .all<{ id: string; path: string; key: string; printSize: string; quantity: number }>()
      ).results;
    },

    async setPrints(galleryId: string, ids: string[], printSize: string, quantity: number) {
      await db
        .prepare(
          `UPDATE selections SET print_size = ?2, quantity = ?3
           WHERE gallery_id = ?1 AND photo_id IN (SELECT value FROM json_each(?4))`,
        )
        .bind(galleryId, printSize, quantity, JSON.stringify(ids))
        .run();
    },

    async objectKeys(galleryId: string) {
      const q = db.prepare('SELECT object_key AS k FROM gallery_photos WHERE gallery_id = ?');
      return (await q.bind(galleryId).all<{ k: string }>()).results.map((r) => r.k);
    },

    /** The rows stay (names and picks are what the kit needs); the photos no longer take space. */
    async markDeleted(id: string, now: Date) {
      await db.batch([
        db
          .prepare("UPDATE galleries SET status = 'deleted', updated_at = ? WHERE id = ?")
          .bind(now.toISOString(), id),
        db.prepare('UPDATE gallery_photos SET bytes = 0 WHERE gallery_id = ?').bind(id),
      ]);
    },

    async deliver(id: string, url: string, now: Date) {
      await db
        .prepare(
          'UPDATE galleries SET delivery_url = ?, delivered_at = ?, reminded_at = NULL, updated_at = ? WHERE id = ?',
        )
        .bind(url, now.toISOString(), now.toISOString(), id)
        .run();
    },

    /** Live galleries that need the owner's eye: cancelled bookings, and ones delivered before `deliveredBefore`. */
    async watched(deliveredBefore: string) {
      const q = db.prepare(
        `SELECT g.id, b.code, b.customer_name AS customerName, g.delivered_at AS deliveredAt,
                g.reminded_at AS remindedAt,
                CASE WHEN b.status = 'cancelled' THEN COALESCE(b.cancelled_at, g.updated_at) END AS cancelledAt
         FROM galleries g JOIN bookings b ON b.id = g.booking_id
         WHERE g.status != 'deleted' AND (b.status = 'cancelled' OR g.delivered_at < ?) ORDER BY g.created_at`,
      );
      return (
        await q.bind(deliveredBefore).all<{
          id: string;
          code: string;
          customerName: string;
          deliveredAt: string | null;
          remindedAt: string | null;
          cancelledAt: string | null;
        }>()
      ).results;
    },

    async reminded(ids: string[], now: Date) {
      await db
        .prepare('UPDATE galleries SET reminded_at = ?1 WHERE id IN (SELECT value FROM json_each(?2))')
        .bind(now.toISOString(), JSON.stringify(ids))
        .run();
    },

    /** Where the owner's mail goes: the studio's email, else the sign-in addresses. */
    async owner() {
      const s = await db.prepare('SELECT email FROM settings WHERE id = 1').first<{ email: string }>();
      if (s?.email) return { ownerEmails: [s.email] };
      const admins = await db.prepare('SELECT email FROM admin_users').all<{ email: string }>();
      return { ownerEmails: admins.results.map((a) => a.email) };
    },

    async reopen(id: string, now: Date) {
      const res = await db
        .prepare("UPDATE galleries SET status = 'open', updated_at = ? WHERE id = ? AND status = 'submitted'")
        .bind(now.toISOString(), id)
        .run();
      return res.meta.changes === 1;
    },

    byId: (id: string) => db.prepare(`${SELECT} WHERE g.id = ?`).bind(id).first<GalleryRow>(),

    /** Galleries that no one new can open at the moment. */
    async locked(now: number) {
      const q = db.prepare(
        `${SELECT} WHERE g.status != 'deleted'
           AND g.id IN (SELECT substr(key, 6) FROM rate_windows WHERE key LIKE 'pins:%' AND locked_until > ?)
         ORDER BY g.created_at DESC`,
      );
      return (await q.bind(now).all<GalleryRow>()).results;
    },

    /** Forgets the wrong tries for one gallery, from every address. */
    async clearLocks(id: string) {
      await db
        .prepare(
          "DELETE FROM rate_windows WHERE key = 'pins:' || ?1 OR substr(key, 1, length(?1) + 5) = 'pin:' || ?1 || ':'",
        )
        .bind(id)
        .run();
    },

    /** What the booked package includes, to start a new gallery with. */
    async packagePhotos(bookingId: string) {
      const row = await db
        .prepare(
          'SELECT p.photos_included AS n FROM bookings b JOIN packages p ON p.id = b.package_id WHERE b.id = ?',
        )
        .bind(bookingId)
        .first<{ n: number | null }>();
      return row?.n ?? null;
    },

    async list(bookingId?: string) {
      const q = bookingId
        ? db.prepare(`${SELECT} WHERE g.booking_id = ? ORDER BY g.created_at DESC`).bind(bookingId)
        : db.prepare(`${SELECT} ORDER BY g.created_at DESC LIMIT 100`);
      return (await q.all<GalleryRow>()).results;
    },

    /** Adds the paths not there yet (one statement), then returns every asked-for photo. */
    async slots(galleryId: string, rows: { id: string; path: string; key: string; object: string }[]) {
      const json = JSON.stringify(rows);
      const [, found] = await db.batch<{ id: string; pathKey: string; status: string }>([
        db
          .prepare(
            `INSERT INTO gallery_photos (id, gallery_id, path, path_key, object_key)
             SELECT json_extract(value, '$.id'), ?1, json_extract(value, '$.path'), json_extract(value, '$.key'),
                    json_extract(value, '$.object')
             FROM json_each(?2) WHERE true ON CONFLICT (gallery_id, path_key) DO NOTHING`,
          )
          .bind(galleryId, json),
        db
          .prepare(
            `SELECT id, path_key AS pathKey, status FROM gallery_photos
             WHERE gallery_id = ?1 AND path_key IN (SELECT json_extract(value, '$.key') FROM json_each(?2))`,
          )
          .bind(galleryId, json),
      ]);
      return found!.results;
    },

    /** How many of these paths are new, and how many photos the gallery holds. */
    async room(galleryId: string, keys: string[]) {
      const row = await db
        .prepare(
          `SELECT (SELECT COUNT(*) FROM gallery_photos WHERE gallery_id = ?1) AS held,
                  (SELECT COUNT(*) FROM gallery_photos
                   WHERE gallery_id = ?1 AND path_key IN (SELECT value FROM json_each(?2))) AS known`,
        )
        .bind(galleryId, JSON.stringify(keys))
        .first<{ held: number; known: number }>();
      return { held: row!.held, fresh: keys.length - row!.known };
    },

    photo: (galleryId: string, photoId: string) =>
      db
        .prepare(
          `SELECT p.object_key AS objectKey, p.status, g.status AS gallery FROM gallery_photos p
           JOIN galleries g ON g.id = p.gallery_id WHERE p.id = ?1 AND g.id = ?2`,
        )
        .bind(photoId, galleryId)
        .first<{ objectKey: string; status: string; gallery: string }>(),

    async ready(photoId: string, width: number, height: number, bytes: number) {
      await db
        .prepare("UPDATE gallery_photos SET status = 'ready', width = ?, height = ?, bytes = ? WHERE id = ?")
        .bind(width, height, bytes, photoId)
        .run();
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
