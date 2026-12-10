import type { EnquiryBody, EnquiryStatus } from '@studio/shared';

export interface EnquiryRow {
  id: string;
  name: string;
  phone: string;
  email: string;
  eventType: string;
  date: string;
  venue: string;
  budget: string;
  message: string;
  status: EnquiryStatus;
  createdAt: string;
}

export function createEnquiriesRepository(db: D1Database) {
  return {
    async insert(id: string, e: Omit<EnquiryBody, 'turnstileToken'>, ipHash: string) {
      await db
        .prepare(
          `INSERT INTO enquiries (id, name, phone, email, event_type, date, venue, budget, message, ip_hash)
           VALUES (?,?,?,?,?,?,?,?,?,?)`,
        )
        .bind(id, e.name, e.phone, e.email, e.eventType, e.date, e.venue, e.budget, e.message, ipHash)
        .run();
    },
    /** Newest first, a page of at most 200. */
    list: async (status: EnquiryStatus | undefined) =>
      (
        await db
          .prepare(
            `SELECT id, name, phone, email, event_type AS eventType, date, venue, budget, message, status,
                    created_at AS createdAt
               FROM enquiries ${status ? 'WHERE status = ?' : ''} ORDER BY created_at DESC, rowid DESC LIMIT 200`,
          )
          .bind(...(status ? [status] : []))
          .all<EnquiryRow>()
      ).results,
    async setStatus(id: string, status: EnquiryStatus) {
      const res = await db.prepare('UPDATE enquiries SET status = ? WHERE id = ?').bind(status, id).run();
      return Boolean(res.meta.changes);
    },
  };
}
export type EnquiriesRepository = ReturnType<typeof createEnquiriesRepository>;
