/** Which photo goes where on the public pages. Pure, so it can be tested. */
import { CHAPTERS, CHAPTER_NAMES, type Chapter, type PublicStoryDetail } from '@studio/shared';
import { orientation } from '@studio/media';

type Shape = { width: number; height: number };
const wide = (p: Shape) => orientation(p.width, p.height) === 'landscape';
const tall = (p: Shape) => orientation(p.width, p.height) === 'portrait';

/** A wide photo for computers and a tall one for phones, taken in the order given; else the first. */
export function bySlot<T extends Shape>(photos: readonly T[]) {
  const first = photos[0];
  if (!first) return null;
  return { wide: photos.find(wide) ?? first, tall: photos.find(tall) ?? first };
}

export type Group<T> = { chapter: Chapter | null; name: string; photos: T[] };

/**
 * A story in the order of the day: one group per marked ceremony, then whatever is unmarked.
 * Nothing marked = one group with no name.
 */
export function groupChapters<T extends { chapter: Chapter | null }>(photos: readonly T[]): Group<T>[] {
  const groups: Group<T>[] = CHAPTERS.map((chapter) => ({
    chapter,
    name: CHAPTER_NAMES[chapter],
    photos: photos.filter((p) => p.chapter === chapter),
  })).filter((g) => g.photos.length > 0);
  const rest = photos.filter((p) => !p.chapter);
  if (rest.length) groups.push({ chapter: null, name: groups.length ? 'And the rest' : '', photos: rest });
  return groups;
}

/** Chapters held after dark are set on midnight. */
export const isNight = (chapter: Chapter | null) => chapter === 'sangeet' || chapter === 'reception';

/** One upright photo each for haldi, mehendi and pheras (the home page arches); empty if any is missing. */
export function rituals(stories: readonly Pick<PublicStoryDetail, 'photos' | 'slug'>[]) {
  const wanted = ['haldi', 'mehendi', 'pheras'] as const;
  const all = stories.flatMap((s) => s.photos.map((photo) => ({ photo, slug: s.slug })));
  const found = wanted.map((chapter) => {
    const mine = all.filter((x) => x.photo.chapter === chapter);
    const pick = mine.find((x) => tall(x.photo)) ?? mine[0];
    return pick && { ...pick, chapter, name: CHAPTER_NAMES[chapter] };
  });
  return found.every(Boolean) ? found.map((f) => f!) : [];
}

/** The date a film camera would print in the corner: 2027-02-14 → 14 02 '27. */
export function dateStamp(day: string | null) {
  const [y, m, d] = (day ?? '').split('-');
  return y && m && d ? `${d} ${m} '${y.slice(2)}` : '';
}
