import { objectPosition } from '@studio/media';

/** The inline style of a photo's frame: an optional fixed shape plus any extra style. */
export function picFrame(ratio?: string, style?: string): string | undefined {
  return [ratio && `aspect-ratio:${ratio}`, style].filter(Boolean).join(';') || undefined;
}

/** The inline style of a cover photo's image: the focal point decides what stays in view. */
export function picImageStyle(
  cover: boolean | undefined,
  focalX?: number | null,
  focalY?: number | null,
): string | undefined {
  return cover ? `object-position:${objectPosition(focalX, focalY)}` : undefined;
}

/** Loading hints: eager for the first picture(s), lazy for the rest. */
export function picLoading(eager?: boolean, priority?: boolean) {
  return {
    loading: eager || priority ? ('eager' as const) : ('lazy' as const),
    fetchpriority: priority ? ('high' as const) : undefined,
  };
}
