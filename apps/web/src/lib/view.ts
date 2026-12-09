import { formatDay } from '@studio/booking-core';
import { type PublicStory } from '@studio/shared';

/** Blank-line separated text → paragraphs. */
export const paragraphs = (text: string) =>
  text
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);

/** "Udaipur, 14 Feb 2027" — whichever parts exist. */
export const storyWhereWhen = (s: Pick<PublicStory, 'venue' | 'eventDate'>) =>
  [s.venue, s.eventDate ? formatDay(s.eventDate) : ''].filter(Boolean).join(', ');

/** Photos without an owner-written description still get a useful alt text. */
export const photoAlt = (alt: string, storyTitle: string, index: number) =>
  alt || `${storyTitle}, photo ${index + 1}`;

export const storyCount = (n: number) => (n === 0 ? 'Coming soon' : n === 1 ? '1 story' : `${n} stories`);

/** Up to `most` photos for the "prints on a table", taking turns between stories and skipping covers first. */
export function printsFrom(
  stories: {
    title: string;
    venue: string | null;
    eventDate?: string | null;
    cover: { id: string } | null;
    photos: { id: string; src: string; width: number; height: number; alt: string }[];
  }[],
  most = 7,
) {
  const queues = stories.map((s) => {
    const others = s.photos.filter((p) => p.id !== s.cover?.id);
    return (others.length ? others : s.photos).map((p, i) => ({
      src: p.src.replace('-1280.webp', '-640.webp'),
      width: p.width,
      height: p.height,
      alt: p.alt || `${s.title}, print ${i + 1}`,
      caption: s.venue || s.title,
      title: s.title,
      date: s.eventDate ?? null,
    }));
  });
  const out: (typeof queues)[number] = [];
  for (let round = 0; out.length < most && queues.some((q) => q.length > round); round++)
    for (const q of queues) if (q[round] && out.length < most) out.push(q[round]!);
  return out;
}
