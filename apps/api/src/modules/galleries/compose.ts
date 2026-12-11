import type { Env } from '../../env';
import { mailerFor } from '../../lib/email';
import { ApiError } from '../../lib/http';
import { hashIp } from '../../lib/iphash';
import { attemptGuard, limiterFor } from '../../lib/ratelimit';
import { billingFromEnv } from './billing';
import type { DomainEvents, EventBus } from '../events';
import { createGalleryAccess, GALLERY_TRIES, PIN_TRIES } from './access';
import { seal, unseal } from '../../lib/secretbox';
import { createGalleriesRepository } from './repository';
import { createGalleriesService } from './service';
import { createGalleryStorage } from './storage';
import { createGalleryCleanup } from './cleanup';
import { purgeGalleryCache } from '../../lib/purge';
import { createStorageUsage } from '../../lib/storageUsage';

function secretOf(env: Env): string {
  const s = env.GALLERY_SECRET ?? '';
  if (s.length < 16) throw new ApiError(500, 'COMMON_MISCONFIGURED', 'GALLERY_SECRET is not set.');
  return s;
}

const mediaBaseOf = (env: Env) => (env.GALLERY_MEDIA_URL ?? '/media/g').replace(/\/+$/, '');

const siteOf = (env: Env) => (env.SITE_URL ?? env.ALLOWED_ORIGINS.split(',')[0] ?? '').replace(/\/$/, '');

export const galleryCleanupFromEnv = (env: Env, now: () => Date = () => new Date()) =>
  createGalleryCleanup({
    repo: createGalleriesRepository(env.DB),
    storage: createGalleryStorage(env.GALLERY),
    usage: createStorageUsage(env.DB, [env.BUCKET, env.PROOFS]),
    purge: () => purgeGalleryCache(env),
    mailer: mailerFor(env),
    adminUrl: `${siteOf(env)}/admin`,
    now,
  });

export const galleriesFromEnv = (env: Env, events: EventBus<DomainEvents>) =>
  createGalleriesService({
    usage: createStorageUsage(env.DB, [env.BUCKET, env.PROOFS]),
    cleanup: galleryCleanupFromEnv(env),
    events,
    billing: billingFromEnv(env),
    mediaBase: mediaBaseOf(env),
    repo: createGalleriesRepository(env.DB),
    storage: createGalleryStorage(env.GALLERY),
    mailer: mailerFor(env),
    seal: (pin) => seal(secretOf(env), pin),
    unseal: (sealed) => unseal(secretOf(env), sealed),
    siteUrl: siteOf(env),
  });

export const galleryAccessFromEnv = (env: Env, events: EventBus<DomainEvents>) =>
  createGalleryAccess({
    events,
    billing: billingFromEnv(env),
    repo: createGalleriesRepository(env.DB),
    unseal: (sealed) => unseal(secretOf(env), sealed),
    secret: () => secretOf(env),
    hashIp: (ip) => hashIp(env.IP_HASH_SECRET, ip),
    limiter: limiterFor(env, 'unlock'),
    byAddress: attemptGuard(env.DB, Date.now, PIN_TRIES, 'pin'),
    byGallery: attemptGuard(env.DB, Date.now, GALLERY_TRIES, 'pins'),
    saving: limiterFor(env, 'select'),
    mediaBase: mediaBaseOf(env),
  });
