import type { Env } from '../env';
import { UPLOAD_SIZES } from '@studio/shared';

export interface PublicPhoto {
  id: string;
  width: number;
  height: number;
  alt: string;
  src: string; // 1280 px: the default
  srcset: string; // 640w, 1280w, 2048w
}

export const mediaBase = (env: Env) => (env.PUBLIC_MEDIA_URL ?? '/media').replace(/\/+$/, '');

/** Pixel width of the copy whose long edge is limited to `size`. */
export function widthAt(p: { width: number; height: number }, size: number) {
  const long = Math.max(p.width, p.height, 1);
  return Math.max(1, Math.round((p.width * Math.min(size, long)) / long));
}

export function publicPhoto(
  env: Env,
  p: { id: string; width: number; height: number; alt: string },
): PublicPhoto {
  const base = `${mediaBase(env)}/photos/${p.id}`;
  return {
    id: p.id,
    width: p.width,
    height: p.height,
    alt: p.alt,
    src: `${base}-1280.webp`,
    // Sizes are long-edge limits (never enlarged), but `w` descriptors must be real pixel widths.
    srcset: UPLOAD_SIZES.map((s) => `${base}-${s}.webp ${widthAt(p, s)}w`).join(', '),
  };
}

type PhotoCols = { pid: string | null; pw: number | null; ph: number | null; palt: string | null };
export const coverFrom = (env: Env, r: PhotoCols): PublicPhoto | null =>
  r.pid ? publicPhoto(env, { id: r.pid, width: r.pw ?? 0, height: r.ph ?? 0, alt: r.palt ?? '' }) : null;
