import {
  UPLOAD_SIZES,
  slugify,
  uniqueSlug,
  type CategoryInput,
  type PhotoCompleteInput,
  type StoryInput,
  type VideoInput,
} from '@studio/shared';
import { nanoid } from 'nanoid';
import type { Clock } from '../../lib/clock';
import { ApiError } from '../../lib/http';
import type { DomainEvents, EventBus } from '../events';
import type { MediaStorage, PublicPhoto } from '../media';
import {
  PORTFOLIO_ALREADY_REGISTERED,
  PORTFOLIO_CATEGORY_NOT_EMPTY,
  PORTFOLIO_NOT_FOUND,
  PORTFOLIO_SLUG_TAKEN,
} from './errors';
import type { PortfolioRepository, PublicStoryRow } from './repository';

const flag = (v: boolean | undefined | null): 0 | 1 => (v ? 1 : 0);
const invalid = (message: string) => new ApiError(400, 'COMMON_INVALID_REQUEST', message);
const notFound = (what: string) => new ApiError(404, PORTFOLIO_NOT_FOUND, `${what} not found`);
const slugTaken = () => new ApiError(409, PORTFOLIO_SLUG_TAKEN, 'That slug is already used');

export interface PortfolioServiceDeps {
  repo: PortfolioRepository;
  media: MediaStorage;
  events: EventBus<DomainEvents>;
  clock: Clock;
  /** Turns a photo row into its public shape (URLs depend on where media is served from). */
  present: (p: {
    id: string;
    width: number;
    height: number;
    alt: string;
    focalX?: number | null;
    focalY?: number | null;
    chapter?: string | null;
  }) => PublicPhoto;
  presentCover: (r: {
    pid: string | null;
    pw: number | null;
    ph: number | null;
    palt: string | null;
    pfx: number | null;
    pfy: number | null;
  }) => PublicPhoto | null;
}

export function createPortfolioService({
  repo,
  media,
  events,
  clock,
  present,
  presentCover,
  /** Refuses when storage is nearly full. */
  room = async () => {},
}: PortfolioServiceDeps & { room?: () => Promise<void> }) {
  const changed = () => events.emit('site.changed', { reason: 'portfolio change' });
  const flags = (r: Record<string, unknown> & { published: number; featured: number }) => ({
    ...r,
    published: r.published === 1,
    featured: r.featured === 1,
  });

  async function freeSlug(table: 'categories' | 'stories', base: string, exceptId = '') {
    return uniqueSlug(base, await repo.slugsLike(table, base, exceptId));
  }
  /** Does a change to a photo of this story (or to an unattached photo) show on the public site? */
  async function affectsPublic(storyId: string | null) {
    if (!storyId) return true;
    return (await repo.storyPublished(storyId))?.published === 1;
  }

  return {
    // ---------------------------------------------------------------- categories
    async listCategories() {
      return (await repo.listCategories()).map((r) => ({ ...r, visible: r.visible === 1 }));
    },
    async createCategory(input: CategoryInput) {
      let slug = input.slug;
      if (slug) {
        if (await repo.slugUsed('categories', slug, '')) throw slugTaken();
      } else slug = await freeSlug('categories', slugify(input.name));
      const id = nanoid();
      await repo.insertCategory({ id, name: input.name, slug, visible: flag(input.visible) });
      if (input.visible) await changed();
      return { id, slug };
    },
    async updateCategory(id: string, input: CategoryInput) {
      const old = await repo.categoryVisible(id);
      if (!old) throw notFound('Category');
      if (input.slug && (await repo.slugUsed('categories', input.slug, id))) throw slugTaken();
      if (input.coverPhotoId && !(await repo.photoInCategory(input.coverPhotoId, id)))
        throw invalid("coverPhotoId: choose a photo from one of this category's stories");
      await repo.updateCategory(id, {
        name: input.name,
        slug: input.slug ?? null,
        visible: flag(input.visible),
        setCover: input.coverPhotoId !== undefined,
        coverPhotoId: input.coverPhotoId ?? null,
      });
      if (old.visible === 1 || input.visible) await changed();
    },
    async categoryPhotos(id: string) {
      if (!(await repo.categoryExists(id))) throw notFound('Category');
      return repo.categoryPhotos(id);
    },
    async deleteCategory(id: string) {
      const cat = await repo.categoryVisible(id);
      if (!cat) throw notFound('Category');
      if ((await repo.storyCount(id)) > 0)
        throw new ApiError(
          409,
          PORTFOLIO_CATEGORY_NOT_EMPTY,
          'This category still has stories. Hide it instead, or move the stories first.',
        );
      await repo.deleteCategory(id);
      if (cat.visible === 1) await changed();
    },

    // ---------------------------------------------------------------- stories
    async listStories(categoryId: string | undefined) {
      return (await repo.listStories(categoryId)).map(flags);
    },
    async story(id: string) {
      const row = await repo.storyById(id);
      if (!row) throw notFound('Story');
      return { ...flags(row), photos: await repo.storyPhotos(id) };
    },
    async createStory(d: StoryInput) {
      if (d.coverPhotoId) throw invalid('coverPhotoId: add photos first, then choose a cover');
      if (!(await repo.categoryExists(d.categoryId))) throw invalid('categoryId: category not found');
      let slug = d.slug;
      if (slug) {
        if (await repo.slugUsed('stories', slug, '')) throw slugTaken();
      } else slug = await freeSlug('stories', slugify(d.title));
      const id = nanoid();
      await repo.insertStory(id, {
        categoryId: d.categoryId,
        title: d.title,
        slug,
        venue: d.venue ?? null,
        eventDate: d.eventDate ?? null,
        description: d.description ?? null,
        coverPhotoId: null,
        published: flag(d.published),
        featured: flag(d.featured),
      });
      if (d.published) await changed();
      return { id, slug };
    },
    async updateStory(id: string, d: StoryInput) {
      const old = await repo.storyPublished(id);
      if (!old) throw notFound('Story');
      if (!(await repo.categoryExists(d.categoryId))) throw invalid('categoryId: category not found');
      if (d.slug && (await repo.slugUsed('stories', d.slug, id))) throw slugTaken();
      if (d.coverPhotoId && !(await repo.photoInStory(d.coverPhotoId, id)))
        throw invalid("coverPhotoId: choose one of this story's photos");
      await repo.updateStory(
        id,
        {
          categoryId: d.categoryId,
          title: d.title,
          slug: d.slug ?? null,
          venue: d.venue ?? null,
          eventDate: d.eventDate ?? null,
          description: d.description ?? null,
          coverPhotoId: d.coverPhotoId ?? null,
          published: flag(d.published),
          featured: flag(d.featured),
        },
        clock.now().toISOString(),
      );
      if (old.published === 1 || d.published) await changed();
    },
    /** Publish / feature toggles without resending the whole story. */
    async patchStory(id: string, p: { published?: boolean; featured?: boolean }) {
      const old = await repo.storyPublished(id);
      if (!old) throw notFound('Story');
      const published = p.published === undefined ? null : flag(p.published);
      const featured = p.featured === undefined ? null : flag(p.featured);
      await repo.patchStory(id, published, featured, clock.now().toISOString());
      if (old.published === 1 || published === 1) await changed();
    },
    async deleteStory(id: string) {
      const old = await repo.storyPublished(id);
      if (!old) throw notFound('Story');
      await media.remove(await repo.photoBasesOfStory(id));
      await repo.deleteStory(id);
      if (old.published === 1) await changed();
    },

    // ---------------------------------------------------------------- photos
    /** 1. The server issues an upload slot. Nothing is public until it is registered. */
    async issueUploadSlot(storyId: string | null) {
      await room();
      if (storyId && !(await repo.storyExists(storyId))) throw invalid('storyId: story not found');
      const base = nanoid(); // 21 chars, URL-safe: also the photo id
      await repo.insertPendingPhoto(base, storyId);
      return { base, sizes: UPLOAD_SIZES };
    },
    /** 2. Stream one size into R2. Allowed while pending (that is how a retry works); refused once ready. */
    async storeUpload(
      base: string,
      size: number,
      body: ReadableStream<Uint8Array> | null,
      contentLength: string | undefined,
    ) {
      const row = await repo.photoById(base);
      if (!row) throw notFound('Upload slot');
      if (row.status !== 'pending')
        throw new ApiError(
          409,
          PORTFOLIO_ALREADY_REGISTERED,
          'This photo is already registered; uploads are closed',
        );
      return media.storeWebp(row.base, size, body, contentLength);
    },
    /** 3. Register: every size must be in R2. Makes the photo ready and appends it to its story. */
    async registerPhoto(base: string, p: PhotoCompleteInput) {
      const row = await repo.photoById(base);
      if (!row) throw notFound('Upload slot');
      const already = () =>
        new ApiError(409, PORTFOLIO_ALREADY_REGISTERED, 'This photo is already registered');
      if (row.status !== 'pending') throw already();
      await media.requireAllSizes(row.base);
      const order = await repo.nextPhotoOrder(row.storyId);
      if (!(await repo.completePhoto(base, p.width, p.height, p.alt, order))) throw already();
      if (await affectsPublic(row.storyId)) await changed();
      return { id: base };
    },
    listPhotos: (storyId: string | undefined) => repo.listPhotos(storyId),
    async updatePhoto(
      id: string,
      p: { storyId?: string | null; alt: string; focalX?: number; focalY?: number; chapter?: string | null },
    ) {
      const row = await repo.photoById(id);
      if (!row || row.status !== 'ready') throw notFound('Photo');
      const target = p.storyId === undefined ? row.storyId : p.storyId;
      if (target && !(await repo.storyExists(target))) throw invalid('storyId: story not found');
      const moved = target !== row.storyId;
      await repo.updatePhoto(id, {
        storyId: target,
        alt: p.alt,
        order: moved ? await repo.nextPhotoOrder(target) : null,
        focalX: p.focalX ?? null,
        focalY: p.focalY ?? null,
        setChapter: p.chapter !== undefined,
        chapter: p.chapter ?? null,
        leftStoryId: moved ? (row.storyId ?? '') : null,
      });
      if ((await affectsPublic(row.storyId)) || (await affectsPublic(target))) await changed();
    },
    async deletePhoto(id: string) {
      const row = await repo.photoById(id);
      if (!row) throw notFound('Photo');
      await media.remove([row.base]);
      await repo.deletePhoto(id);
      await events.emit('photo.deleted', { photoId: id }); // the about-page photo lets go of it
      if (row.status === 'ready' && (await affectsPublic(row.storyId))) await changed();
    },
    /** Is this a ready photo? (The studio module checks its about-page photo with it.) */
    photoReady: (id: string) => repo.photoReady(id),
    async readyPhoto(id: string | null) {
      const r = id ? await repo.readyPhoto(id) : null;
      return r ? present(r) : null;
    },

    // ---------------------------------------------------------------- films
    listFilms: () => repo.listVideos(),
    async createFilm(v: VideoInput) {
      await this.checkFilmRefs(v);
      const id = nanoid();
      await repo.insertVideo(id, filmRow(v));
      await changed();
      return { id };
    },
    async updateFilm(id: string, v: VideoInput) {
      if (!(await repo.videoExists(id))) throw notFound('Film');
      await this.checkFilmRefs(v);
      await repo.updateVideo(id, filmRow(v));
      await changed();
    },
    async deleteFilm(id: string) {
      if (!(await repo.deleteVideo(id))) throw notFound('Film');
      await changed();
    },
    async checkFilmRefs(v: VideoInput) {
      if (v.storyId && !(await repo.storyExists(v.storyId))) throw invalid('storyId: story not found');
      if (v.categoryId && !(await repo.categoryExists(v.categoryId)))
        throw invalid('categoryId: category not found');
      if (v.storyId && v.categoryId) throw invalid('Attach a film to a story or a category, not both');
    },

    // ---------------------------------------------------------------- public reads
    async publicCategories() {
      const [rows, covers] = await Promise.all([repo.publicCategories(), repo.publicCategoryCovers()]);
      const cover = new Map(covers.map((r) => [r.cid, present(r)]));
      return rows.map((r) => ({ ...r, cover: cover.get(r.id) ?? null }));
    },
    async publicStories(categorySlug: string | undefined, featuredOnly: boolean) {
      return (await repo.publicStories(categorySlug, featuredOnly)).map(publicStoryJson);
    },
    async publicStory(slug: string) {
      const row = await repo.publicStory(slug);
      if (!row) throw notFound('Story');
      const { photos, videos } = await repo.publicStoryParts(row.id);
      return {
        ...publicStoryJson(row),
        photos: (photos as unknown as Parameters<typeof present>[0][]).map(present),
        videos,
      };
    },
    publicFilms: () => repo.publicVideos(),
  };

  function publicStoryJson(r: PublicStoryRow) {
    return {
      id: r.id,
      title: r.title,
      slug: r.slug,
      venue: r.venue,
      eventDate: r.eventDate,
      description: r.description,
      featured: r.featured === 1,
      category: { slug: r.categorySlug, name: r.categoryName },
      photoCount: r.photoCount,
      cover: presentCover(r),
    };
  }
  function filmRow(v: VideoInput) {
    return {
      storyId: v.storyId ?? null,
      categoryId: v.categoryId ?? null,
      provider: v.provider,
      url: v.url,
      title: v.title,
    };
  }
}
export type PortfolioService = ReturnType<typeof createPortfolioService>;
