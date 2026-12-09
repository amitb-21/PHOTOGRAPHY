import { nextSort } from '../../lib/db';

/** All SQL for categories, stories, photos and films. Public reads are at the bottom. */
export interface PhotoRow {
  id: string;
  storyId: string | null;
  status: string;
  base: string;
}
export type Flagged<T> = Omit<T, 'visible' | 'published' | 'featured'>;

const STORY_COLS = `s.id, s.category_id AS categoryId, s.title, s.slug, s.venue, s.event_date AS eventDate, s.description,
  s.cover_photo_id AS coverPhotoId, s.sort_order AS sortOrder, s.published, s.featured, s.updated_at AS updatedAt`;

export interface StoryWrite {
  categoryId: string;
  title: string;
  slug: string | null;
  venue: string | null;
  eventDate: string | null;
  description: string | null;
  coverPhotoId: string | null;
  published: 0 | 1;
  featured: 0 | 1;
}

export function createPortfolioRepository(db: D1Database) {
  const one = <T>(sql: string, ...binds: unknown[]) =>
    db
      .prepare(sql)
      .bind(...binds)
      .first<T>();
  const all = async <T>(sql: string, ...binds: unknown[]) =>
    (
      await db
        .prepare(sql)
        .bind(...binds)
        .all<T>()
    ).results;
  const exists = async (sql: string, ...binds: unknown[]) => (await one(sql, ...binds)) !== null;

  return {
    // ---------------------------------------------------------------- slugs
    /** Slugs that start with `base` ("base", "base-2"…), for picking a free one. */
    slugsLike: (table: 'categories' | 'stories', base: string, exceptId: string) =>
      all<{ slug: string }>(
        `SELECT slug FROM ${table} WHERE (slug = ?1 OR slug LIKE ?1 || '-%') AND id <> ?2`,
        base,
        exceptId,
      ).then((rows) => rows.map((r) => r.slug)),
    slugUsed: (table: 'categories' | 'stories', slug: string, exceptId: string) =>
      exists(`SELECT 1 FROM ${table} WHERE slug = ? AND id <> ?`, slug, exceptId),

    // ---------------------------------------------------------------- categories
    listCategories: () =>
      all<{
        id: string;
        name: string;
        slug: string;
        sortOrder: number;
        visible: number;
        coverPhotoId: string | null;
        storyCount: number;
      }>(
        `SELECT c.id, c.name, c.slug, c.sort_order AS sortOrder, c.visible, c.cover_photo_id AS coverPhotoId,
                (SELECT COUNT(*) FROM stories s WHERE s.category_id = c.id) AS storyCount
           FROM categories c ORDER BY c.sort_order, c.name`,
      ),
    categoryVisible: (id: string) =>
      one<{ visible: number }>('SELECT visible FROM categories WHERE id = ?', id),
    categoryExists: (id: string) => exists('SELECT 1 FROM categories WHERE id = ?', id),
    async insertCategory(c: { id: string; name: string; slug: string; visible: 0 | 1 }) {
      await db
        .prepare('INSERT INTO categories (id, name, slug, sort_order, visible) VALUES (?,?,?,?,?)')
        .bind(c.id, c.name, c.slug, await nextSort({ DB: db }, 'categories'), c.visible)
        .run();
    },
    /** A cover must be a ready photo of one of this category's stories. */
    photoInCategory: (photoId: string, categoryId: string) =>
      exists(
        `SELECT 1 FROM photos p JOIN stories s ON s.id = p.story_id
          WHERE p.id = ? AND p.status = 'ready' AND s.category_id = ?`,
        photoId,
        categoryId,
      ),
    async updateCategory(
      id: string,
      c: {
        name: string;
        slug: string | null;
        visible: 0 | 1;
        setCover: boolean;
        coverPhotoId: string | null;
      },
    ) {
      await db
        .prepare(
          `UPDATE categories SET name = ?, slug = COALESCE(?, slug), visible = ?,
             cover_photo_id = CASE WHEN ? THEN ? ELSE cover_photo_id END WHERE id = ?`,
        )
        .bind(c.name, c.slug, c.visible, c.setCover ? 1 : 0, c.coverPhotoId, id)
        .run();
    },
    categoryPhotos: (categoryId: string) =>
      all(
        `SELECT p.id, p.story_id AS storyId, s.title AS storyTitle, p.width, p.height, p.alt,
                p.focal_x AS focalX, p.focal_y AS focalY, p.chapter
           FROM photos p JOIN stories s ON s.id = p.story_id
          WHERE s.category_id = ? AND p.status = 'ready'
          ORDER BY s.sort_order, s.created_at, p.sort_order, p.created_at`,
        categoryId,
      ),
    storyCount: async (categoryId: string) =>
      (await one<{ n: number }>('SELECT COUNT(*) AS n FROM stories WHERE category_id = ?', categoryId))?.n ??
      0,
    async deleteCategory(id: string) {
      await db.prepare('DELETE FROM categories WHERE id = ?').bind(id).run();
    },

    // ---------------------------------------------------------------- stories
    listStories: (categoryId: string | undefined) =>
      all<Record<string, unknown> & { published: number; featured: number }>(
        `SELECT ${STORY_COLS}, (SELECT COUNT(*) FROM photos p WHERE p.story_id = s.id AND p.status = 'ready') AS photoCount,
                COALESCE(s.cover_photo_id, (SELECT p.id FROM photos p WHERE p.story_id = s.id AND p.status = 'ready'
                                             ORDER BY p.sort_order, p.created_at LIMIT 1)) AS thumbId
           FROM stories s ${categoryId ? 'WHERE s.category_id = ?' : ''} ORDER BY s.category_id, s.sort_order, s.created_at`,
        ...(categoryId ? [categoryId] : []),
      ),
    storyById: (id: string) =>
      one<Record<string, unknown> & { published: number; featured: number }>(
        `SELECT ${STORY_COLS} FROM stories s WHERE s.id = ?`,
        id,
      ),
    storyPhotos: (storyId: string) =>
      all(
        `SELECT id, width, height, alt, sort_order AS sortOrder, focal_x AS focalX, focal_y AS focalY, chapter
           FROM photos WHERE story_id = ? AND status = 'ready' ORDER BY sort_order, created_at`,
        storyId,
      ),
    storyPublished: (id: string) =>
      one<{ published: number }>('SELECT published FROM stories WHERE id = ?', id),
    storyExists: (id: string) => exists('SELECT 1 FROM stories WHERE id = ?', id),
    photoInStory: (photoId: string, storyId: string) =>
      exists("SELECT 1 FROM photos WHERE id = ? AND story_id = ? AND status = 'ready'", photoId, storyId),
    async insertStory(id: string, s: StoryWrite & { slug: string }) {
      await db
        .prepare(
          'INSERT INTO stories (id, category_id, title, slug, venue, event_date, description, sort_order, published, featured) VALUES (?,?,?,?,?,?,?,?,?,?)',
        )
        .bind(
          id,
          s.categoryId,
          s.title,
          s.slug,
          s.venue,
          s.eventDate,
          s.description,
          await nextSort({ DB: db }, 'stories', 'category_id = ?', s.categoryId),
          s.published,
          s.featured,
        )
        .run();
    },
    async updateStory(id: string, s: StoryWrite, nowIso: string) {
      await db
        .prepare(
          `UPDATE stories SET category_id = ?, title = ?, slug = COALESCE(?, slug), venue = ?, event_date = ?, description = ?,
             cover_photo_id = ?, published = ?, featured = ?, updated_at = ? WHERE id = ?`,
        )
        .bind(
          s.categoryId,
          s.title,
          s.slug,
          s.venue,
          s.eventDate,
          s.description,
          s.coverPhotoId,
          s.published,
          s.featured,
          nowIso,
          id,
        )
        .run();
    },
    async patchStory(id: string, published: 0 | 1 | null, featured: 0 | 1 | null, nowIso: string) {
      await db
        .prepare(
          'UPDATE stories SET published = COALESCE(?, published), featured = COALESCE(?, featured), updated_at = ? WHERE id = ?',
        )
        .bind(published, featured, nowIso, id)
        .run();
    },
    photoBasesOfStory: (storyId: string) =>
      all<{ base: string }>('SELECT r2_key_base AS base FROM photos WHERE story_id = ?', storyId).then((r) =>
        r.map((p) => p.base),
      ),
    async deleteStory(id: string) {
      await db.prepare('DELETE FROM stories WHERE id = ?').bind(id).run(); // photos and story films cascade
    },

    // ---------------------------------------------------------------- photos
    photoById: (id: string) =>
      one<PhotoRow>(
        'SELECT id, story_id AS storyId, status, r2_key_base AS base FROM photos WHERE id = ?',
        id,
      ),
    photoReady: (id: string) => exists("SELECT 1 FROM photos WHERE id = ? AND status = 'ready'", id),
    async insertPendingPhoto(base: string, storyId: string | null) {
      await db
        .prepare(
          "INSERT INTO photos (id, story_id, r2_key_base, width, height, status, sort_order) VALUES (?,?,?,?,?,'pending',0)",
        )
        .bind(base, storyId, `photos/${base}`, 0, 0)
        .run();
    },
    nextPhotoOrder: (storyId: string | null) =>
      nextSort(
        { DB: db },
        'photos',
        storyId ? "story_id = ? AND status = 'ready'" : "story_id IS NULL AND status = 'ready'",
        ...(storyId ? [storyId] : []),
      ),
    /** Makes a pending photo ready. False when someone else registered it first. */
    async completePhoto(base: string, width: number, height: number, alt: string, order: number) {
      const r = await db
        .prepare(
          "UPDATE photos SET status = 'ready', width = ?, height = ?, alt = ?, sort_order = ? WHERE id = ? AND status = 'pending'",
        )
        .bind(width, height, alt, order, base)
        .run();
      return Boolean(r.meta.changes);
    },
    listPhotos: (storyId: string | undefined) =>
      all(
        `SELECT id, story_id AS storyId, width, height, alt, sort_order AS sortOrder,
                focal_x AS focalX, focal_y AS focalY, chapter FROM photos
          WHERE status = 'ready' ${storyId ? 'AND story_id = ?' : ''} ORDER BY sort_order, created_at`,
        ...(storyId ? [storyId] : []),
      ),
    async updatePhoto(
      id: string,
      p: {
        storyId: string | null;
        alt: string;
        order: number | null;
        focalX: number | null;
        focalY: number | null;
        setChapter: boolean;
        chapter: string | null;
        /** The photo moved out of this story: it can no longer be that story's cover. */
        leftStoryId: string | null;
      },
    ) {
      const stmts = [
        db
          .prepare(
            `UPDATE photos SET story_id = ?, alt = ?, sort_order = COALESCE(?, sort_order),
               focal_x = COALESCE(?, focal_x), focal_y = COALESCE(?, focal_y),
               chapter = CASE WHEN ? THEN ? ELSE chapter END WHERE id = ?`,
          )
          .bind(p.storyId, p.alt, p.order, p.focalX, p.focalY, p.setChapter ? 1 : 0, p.chapter, id),
      ];
      if (p.leftStoryId !== null)
        stmts.push(
          db
            .prepare('UPDATE stories SET cover_photo_id = NULL WHERE cover_photo_id = ? AND id = ?')
            .bind(id, p.leftStoryId),
        );
      await db.batch(stmts);
    },
    async deletePhoto(id: string) {
      await db.batch([
        db.prepare('UPDATE stories SET cover_photo_id = NULL WHERE cover_photo_id = ?').bind(id),
        db.prepare('UPDATE categories SET cover_photo_id = NULL WHERE cover_photo_id = ?').bind(id),
        db.prepare('DELETE FROM photos WHERE id = ?').bind(id),
      ]);
    },

    // ---------------------------------------------------------------- films (the `videos` table)
    listVideos: () =>
      all(
        'SELECT id, story_id AS storyId, category_id AS categoryId, provider, url, title, sort_order AS sortOrder FROM videos ORDER BY sort_order, rowid',
      ),
    videoExists: (id: string) => exists('SELECT 1 FROM videos WHERE id = ?', id),
    async insertVideo(
      id: string,
      v: { storyId: string | null; categoryId: string | null; provider: string; url: string; title: string },
    ) {
      await db
        .prepare(
          'INSERT INTO videos (id, story_id, category_id, provider, url, title, sort_order) VALUES (?,?,?,?,?,?,?)',
        )
        .bind(id, v.storyId, v.categoryId, v.provider, v.url, v.title, await nextSort({ DB: db }, 'videos'))
        .run();
    },
    async updateVideo(
      id: string,
      v: { storyId: string | null; categoryId: string | null; provider: string; url: string; title: string },
    ) {
      await db
        .prepare(
          'UPDATE videos SET story_id = ?, category_id = ?, provider = ?, url = ?, title = ? WHERE id = ?',
        )
        .bind(v.storyId, v.categoryId, v.provider, v.url, v.title, id)
        .run();
    },
    async deleteVideo(id: string) {
      const r = await db.prepare('DELETE FROM videos WHERE id = ?').bind(id).run();
      return Boolean(r.meta.changes);
    },

    // ---------------------------------------------------------------- public reads (published and visible rows only)
    publicCategories: () =>
      all<{ id: string; name: string; slug: string; storyCount: number }>(
        `SELECT c.id, c.name, c.slug,
                (SELECT COUNT(*) FROM stories s WHERE s.category_id = c.id AND s.published = 1) AS storyCount
           FROM categories c WHERE c.visible = 1 ORDER BY c.sort_order, c.name`,
      ),
    /** The chosen cover counts only while it is a ready photo of a published story in the same category. */
    publicCategoryCovers: () =>
      all<{
        cid: string;
        id: string;
        width: number;
        height: number;
        alt: string;
        focalX: number;
        focalY: number;
        chapter: string | null;
      }>(
        `SELECT c.id AS cid, p.id, p.width, p.height, p.alt, p.focal_x AS focalX, p.focal_y AS focalY, p.chapter
           FROM categories c
           JOIN photos p ON p.id = c.cover_photo_id AND p.status = 'ready'
           JOIN stories s ON s.id = p.story_id AND s.category_id = c.id AND s.published = 1
          WHERE c.visible = 1`,
      ),
    publicStories: (categorySlug: string | undefined, featuredOnly: boolean) => {
      const binds: string[] = [];
      let where = '';
      if (categorySlug) {
        where += ' AND c.slug = ?';
        binds.push(categorySlug);
      }
      if (featuredOnly) where += ' AND s.featured = 1';
      return all<PublicStoryRow>(
        `SELECT ${PUBLIC_STORY_COLS} ${PUBLIC_STORY_FROM}${where} ORDER BY s.sort_order, s.event_date DESC, s.created_at DESC`,
        ...binds,
      );
    },
    publicStory: (slug: string) =>
      one<PublicStoryRow>(`SELECT ${PUBLIC_STORY_COLS} ${PUBLIC_STORY_FROM} AND s.slug = ?`, slug),
    async publicStoryParts(storyId: string) {
      const [photos, videos] = await db.batch<Record<string, unknown>>([
        db
          .prepare(
            `SELECT id, width, height, alt, focal_x AS focalX, focal_y AS focalY, chapter FROM photos
              WHERE story_id = ? AND status = 'ready' ORDER BY sort_order, created_at`,
          )
          .bind(storyId),
        db
          .prepare('SELECT id, provider, url, title FROM videos WHERE story_id = ? ORDER BY sort_order')
          .bind(storyId),
      ]);
      return { photos: photos!.results, videos: videos!.results };
    },
    /** Studio-wide films, plus films attached to a published story or a visible category. */
    publicVideos: () =>
      all(
        `SELECT v.id, v.provider, v.url, v.title, s.slug AS storySlug
           FROM videos v
           LEFT JOIN stories s ON s.id = v.story_id
           LEFT JOIN categories c ON c.id = v.category_id
          WHERE (v.story_id IS NULL AND v.category_id IS NULL)
             OR (s.published = 1)
             OR (v.story_id IS NULL AND c.visible = 1)
          ORDER BY v.sort_order, v.rowid`,
      ),
    /** One ready photo as a public photo row (used for the about-page photo). */
    readyPhoto: (id: string) =>
      one<{ id: string; width: number; height: number; alt: string; focalX: number; focalY: number }>(
        "SELECT id, width, height, alt, focal_x AS focalX, focal_y AS focalY FROM photos WHERE id = ? AND status = 'ready'",
        id,
      ),
  };
}
export type PortfolioRepository = ReturnType<typeof createPortfolioRepository>;

const PUBLIC_STORY_COLS = `
  s.id, s.title, s.slug, s.venue, s.event_date AS eventDate, s.description, s.featured,
  c.slug AS categorySlug, c.name AS categoryName,
  (SELECT COUNT(*) FROM photos p WHERE p.story_id = s.id AND p.status = 'ready') AS photoCount,
  cp.id AS pid, cp.width AS pw, cp.height AS ph, cp.alt AS palt, cp.focal_x AS pfx, cp.focal_y AS pfy`;

// Cover = chosen photo if it belongs to the story, else the first photo by order.
const PUBLIC_STORY_FROM = `
  FROM stories s
  JOIN categories c ON c.id = s.category_id
  LEFT JOIN photos cp ON cp.id = COALESCE(
    (SELECT id FROM photos WHERE id = s.cover_photo_id AND story_id = s.id AND status = 'ready'),
    (SELECT id FROM photos WHERE story_id = s.id AND status = 'ready' ORDER BY sort_order, created_at LIMIT 1))
  WHERE s.published = 1 AND c.visible = 1`;

export interface PublicStoryRow {
  id: string;
  title: string;
  slug: string;
  venue: string | null;
  eventDate: string | null;
  description: string | null;
  featured: number;
  categorySlug: string;
  categoryName: string;
  photoCount: number;
  pid: string | null;
  pw: number | null;
  ph: number | null;
  palt: string | null;
  pfx: number | null;
  pfy: number | null;
}
