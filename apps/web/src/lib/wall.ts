import type { PublicPhoto, PublicStory } from '@studio/shared';
import { api } from './site';

/** Photos from the given stories, taking one from each in turn so neighbours differ. Build time only. */
export async function photosOf(stories: PublicStory[], limit = 24): Promise<PublicPhoto[]> {
  const details = await Promise.all(stories.slice(0, 8).map((s) => api.story(s.slug)));
  const out: PublicPhoto[] = [];
  for (let i = 0; out.length < limit && details.some((d) => i < d.photos.length); i++) {
    for (const d of details) {
      const photo = d.photos[i];
      if (photo && out.length < limit) out.push(photo);
    }
  }
  return out;
}

/** Splits photos into `count` rows, repeating them until each row holds at least `min`. */
export function rowsOf<T>(items: T[], count: number, min: number): T[][] {
  if (items.length === 0) return [];
  return Array.from({ length: count }, (_, r) =>
    Array.from({ length: Math.max(min, Math.ceil(items.length / count)) }, (_, i) => {
      return items[(r + i * count) % items.length]!;
    }),
  );
}
