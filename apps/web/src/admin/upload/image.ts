/** Pure image helpers (shared by the worker, the queue and tests). */

/** Fit inside a long-edge limit without ever enlarging. */
export function fitLongEdge(width: number, height: number, limit: number) {
  const scale = Math.min(1, limit / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export type PhotoKind = 'jpeg' | 'png' | 'webp' | 'heic';

/** Phones are unreliable about MIME types (HEIC is often ''), so fall back to the file name. */
export function photoKind(file: { name: string; type: string }): PhotoKind | null {
  const type = file.type.toLowerCase();
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? '';
  if (type === 'image/heic' || type === 'image/heif' || ext === 'heic' || ext === 'heif') return 'heic';
  if (type === 'image/jpeg' || ext === 'jpg' || ext === 'jpeg') return 'jpeg';
  if (type === 'image/png' || ext === 'png') return 'png';
  if (type === 'image/webp' || ext === 'webp') return 'webp';
  return null;
}

export const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';

export const MESSAGES = {
  heic: "This photo format isn't supported on this browser; export as JPEG",
  wrongType: 'Only JPEG, PNG, WebP and HEIC photos can be added',
  unreadable: "This file couldn't be read as a photo. Try another copy of it",
  noCanvas: 'This browser is too old to prepare photos. Update it and try again',
} as const;
