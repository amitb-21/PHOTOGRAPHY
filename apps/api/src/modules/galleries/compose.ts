import type { Env } from '../../env';
import { ApiError } from '../../lib/http';
import { seal, unseal } from '../../lib/secretbox';
import { createGalleriesRepository } from './repository';
import { createGalleriesService } from './service';
import { createGalleryStorage } from './storage';

function secretOf(env: Env): string {
  const s = env.GALLERY_SECRET ?? '';
  if (s.length < 16) throw new ApiError(500, 'COMMON_MISCONFIGURED', 'GALLERY_SECRET is not set.');
  return s;
}

export const galleriesFromEnv = (env: Env) =>
  createGalleriesService({
    repo: createGalleriesRepository(env.DB),
    storage: createGalleryStorage(env.GALLERY),
    seal: (pin) => seal(secretOf(env), pin),
    unseal: (sealed) => unseal(secretOf(env), sealed),
    siteUrl: (env.SITE_URL ?? env.ALLOWED_ORIGINS.split(',')[0] ?? '').replace(/\/$/, ''),
  });
