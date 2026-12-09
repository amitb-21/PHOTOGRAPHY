import { orientation } from '@studio/media';

/**
 * Story page layout. Photos keep the owner's order and are never cropped:
 * - a landscape photo takes the full width;
 * - two upright (portrait or square) photos in a row sit side by side;
 * - a lone upright photo shares its spread with a block of words, on alternating sides.
 */
export type Spread<T> =
  | { kind: 'full'; photo: T }
  | { kind: 'pair'; photos: [T, T] }
  | { kind: 'aside'; photo: T; side: 'left' | 'right' };

export function spreads<T extends { width: number; height: number }>(photos: readonly T[]): Spread<T>[] {
  const out: Spread<T>[] = [];
  const wide = (p: T) => orientation(p.width, p.height) === 'landscape';
  let asides = 0;
  for (let i = 0; i < photos.length; i++) {
    const photo = photos[i]!;
    const next = photos[i + 1];
    if (wide(photo)) out.push({ kind: 'full', photo });
    else if (next && !wide(next)) {
      out.push({ kind: 'pair', photos: [photo, next] });
      i++;
    } else out.push({ kind: 'aside', photo, side: asides++ % 2 ? 'right' : 'left' });
  }
  return out;
}
