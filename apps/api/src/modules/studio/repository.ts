import { nextSort } from '../../lib/db';

/** All SQL for the studio's details (the one `settings` row, columns about the studio) and testimonials. */
export interface SettingsRow {
  studioName: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  whatsapp: string;
  instagram: string;
  aboutTitle: string;
  aboutBody: string;
  aboutPhotoId: string | null;
  mapsUrl: string;
}
export interface TestimonialWrite {
  name: string;
  text: string;
  eventType: string | null;
  visible: 0 | 1;
}

export function createStudioRepository(db: D1Database) {
  return {
    settings: () =>
      db
        .prepare(
          `SELECT studio_name AS studioName, tagline, address, phone, email, whatsapp, instagram,
             about_title AS aboutTitle, about_body AS aboutBody, about_photo_id AS aboutPhotoId, maps_url AS mapsUrl FROM settings WHERE id = 1`,
        )
        .first<SettingsRow>(),
    async saveSettings(d: SettingsRow) {
      await db
        .prepare(
          `UPDATE settings SET studio_name = ?, tagline = ?, address = ?, phone = ?, email = ?, whatsapp = ?, instagram = ?,
             about_title = ?, about_body = ?, about_photo_id = ?, maps_url = ? WHERE id = 1`,
        )
        .bind(
          d.studioName,
          d.tagline,
          d.address,
          d.phone,
          d.email,
          d.whatsapp,
          d.instagram,
          d.aboutTitle,
          d.aboutBody,
          d.aboutPhotoId,
          d.mapsUrl,
        )
        .run();
    },
    async clearAboutPhoto(photoId: string) {
      await db
        .prepare('UPDATE settings SET about_photo_id = NULL WHERE about_photo_id = ?')
        .bind(photoId)
        .run();
    },

    async listTestimonials() {
      const { results } = await db
        .prepare(
          'SELECT id, name, text, event_type AS eventType, sort_order AS sortOrder, visible FROM testimonials ORDER BY sort_order, rowid',
        )
        .all<{ visible: number }>();
      return results;
    },
    testimonialVisible: (id: string) =>
      db.prepare('SELECT visible FROM testimonials WHERE id = ?').bind(id).first<{ visible: number }>(),
    async insertTestimonial(id: string, t: TestimonialWrite) {
      await db
        .prepare(
          'INSERT INTO testimonials (id, name, text, event_type, sort_order, visible) VALUES (?,?,?,?,?,?)',
        )
        .bind(id, t.name, t.text, t.eventType, await nextSort({ DB: db }, 'testimonials'), t.visible)
        .run();
    },
    async updateTestimonial(id: string, t: TestimonialWrite) {
      await db
        .prepare('UPDATE testimonials SET name = ?, text = ?, event_type = ?, visible = ? WHERE id = ?')
        .bind(t.name, t.text, t.eventType, t.visible, id)
        .run();
    },
    async deleteTestimonial(id: string) {
      await db.prepare('DELETE FROM testimonials WHERE id = ?').bind(id).run();
    },
    async publicTestimonials() {
      const { results } = await db
        .prepare(
          'SELECT id, name, text, event_type AS eventType FROM testimonials WHERE visible = 1 ORDER BY sort_order, rowid',
        )
        .all();
      return results;
    },
  };
}
export type StudioRepository = ReturnType<typeof createStudioRepository>;
