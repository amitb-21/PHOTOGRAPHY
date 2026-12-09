/** Photo shapes and focal points: how a picture sits in a slot of a fixed shape. */
export type Orientation = 'portrait' | 'landscape' | 'square';

/** Within 10% of equal sides counts as square. */
export function orientation(width: number, height: number): Orientation {
  const ratio = width / height;
  if (ratio > 1.1) return 'landscape';
  if (ratio < 0.9) return 'portrait';
  return 'square';
}

/** Centre across, a third down: where faces usually are. */
export const DEFAULT_FOCAL = { x: 0.5, y: 0.35 } as const;

const percent = (value: number | null | undefined, fallback: number) => {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return `${Math.round(Math.min(1, Math.max(0, n)) * 1000) / 10}%`;
};

/** CSS object-position for an object-fit: cover image. Values are 0 to 1; anything missing uses the default. */
export function objectPosition(focalX?: number | null, focalY?: number | null): string {
  return `${percent(focalX, DEFAULT_FOCAL.x)} ${percent(focalY, DEFAULT_FOCAL.y)}`;
}
