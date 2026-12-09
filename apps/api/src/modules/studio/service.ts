import type { SettingsInput, TestimonialInput } from '@studio/shared';
import { nanoid } from 'nanoid';
import { ApiError } from '../../lib/http';
import type { DomainEvents, EventBus } from '../events';
import type { PublicPhoto } from '../media';
import { STUDIO_NOT_FOUND } from './errors';
import type { StudioRepository } from './repository';

const flag = (v: boolean | undefined | null): 0 | 1 => (v ? 1 : 0);
const notFound = (what: string) => new ApiError(404, STUDIO_NOT_FOUND, `${what} not found`);

export interface StudioServiceDeps {
  repo: StudioRepository;
  events: EventBus<DomainEvents>;
  /** The portfolio's photos, as far as the studio needs them (the about-page photo). */
  photos: {
    isReady(id: string): Promise<boolean>;
    publicPhoto(id: string | null): Promise<PublicPhoto | null>;
  };
  mediaBase: string;
}

export function createStudioService({ repo, events, photos, mediaBase }: StudioServiceDeps) {
  const changed = () => events.emit('site.changed', { reason: 'studio change' });
  return {
    settings: () => repo.settings(),
    async saveSettings(d: SettingsInput) {
      if (d.aboutPhotoId && !(await photos.isReady(d.aboutPhotoId)))
        throw new ApiError(400, 'COMMON_INVALID_REQUEST', 'aboutPhotoId: photo not found');
      await repo.saveSettings({ ...d, aboutPhotoId: d.aboutPhotoId ?? null });
      await changed();
    },
    /** A photo was deleted: the about page lets go of it. */
    forgetPhoto: (photoId: string) => repo.clearAboutPhoto(photoId),

    /** The public site details, with the about photo ready to show. */
    async publicSite() {
      const s = await repo.settings();
      if (!s) throw new ApiError(404, STUDIO_NOT_FOUND, 'Not found');
      const { aboutPhotoId, ...rest } = s;
      return { ...rest, aboutPhoto: await photos.publicPhoto(aboutPhotoId), mediaBase };
    },

    // ---------------------------------------------------------------- testimonials
    async listTestimonials() {
      return (await repo.listTestimonials()).map((r) => ({ ...r, visible: r.visible === 1 }));
    },
    async createTestimonial(p: TestimonialInput) {
      const id = nanoid();
      await repo.insertTestimonial(id, row(p));
      if (p.visible) await changed();
      return { id };
    },
    async updateTestimonial(id: string, p: TestimonialInput) {
      const old = await repo.testimonialVisible(id);
      if (!old) throw notFound('Testimonial');
      await repo.updateTestimonial(id, row(p));
      if (old.visible === 1 || p.visible) await changed();
    },
    async deleteTestimonial(id: string) {
      const old = await repo.testimonialVisible(id);
      if (!old) throw notFound('Testimonial');
      await repo.deleteTestimonial(id);
      if (old.visible === 1) await changed();
    },
    publicTestimonials: () => repo.publicTestimonials(),
  };
  function row(p: TestimonialInput) {
    return { name: p.name, text: p.text, eventType: p.eventType ?? null, visible: flag(p.visible) };
  }
}
export type StudioService = ReturnType<typeof createStudioService>;
