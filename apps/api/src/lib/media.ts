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
    srcset: UPLOAD_SIZES.map((s) => `${base}-${s}.webp ${s}w`).join(', '),
  };
}

type PhotoCols = { pid: string | null; pw: number | null; ph: number | null; palt: string | null };
export const coverFrom = (env: Env, r: PhotoCols): PublicPhoto | null =>
  r.pid ? publicPhoto(env, { id: r.pid, width: r.pw ?? 0, height: r.ph ?? 0, alt: r.palt ?? '' }) : null;
