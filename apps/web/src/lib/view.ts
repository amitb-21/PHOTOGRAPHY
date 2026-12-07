import { formatDay, type PublicStory } from '@studio/shared';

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
