import type { DomainEvents, EventBus } from './modules/events';

export interface Env {
  DB: D1Database;
  BUCKET: R2Bucket;
  /** Private bucket for payment screenshots; never public. Read only through the admin route. */
  PROOFS: R2Bucket;
  /** Gallery previews, in their own bucket: public by unguessable name on its own domain (DECISIONS #39). */
  GALLERY: R2Bucket;
  /** Production secrets, to clear cached gallery photos after a delete (lib/purge.ts). */
  CF_ZONE_ID?: string;
  CF_PURGE_TOKEN?: string;
  ASSETS?: Fetcher;
  /** 'development' enables dev-only routes (/media/*, PBKDF2 bench). Anything else is treated as production. */
  ENV: string;
  /** 'true' sets the Secure flag on the session cookie. Always true when ENV === 'production'. */
  COOKIE_SECURE?: string;
  ALLOWED_ORIGINS: string;
  /** SECRET. Pages deploy hook URL (production: wrangler secret) or the local watcher URL (.dev.vars). Never in wrangler.toml. */
  REBUILD_HOOK_URL?: string;
  PUBLIC_MEDIA_URL?: string;
  /** Where the gallery bucket is served: `/media/g` locally, the owner’s photo domain in production. */
  GALLERY_MEDIA_URL?: string;
  /** The public site's address (https://…), for links in emails. Falls back to the first allowed origin. */
  SITE_URL?: string;
  EMAIL_MODE?: string;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  /** SECRET (16+ characters). Key for HMAC-SHA256 of client IPs (lib/iphash.ts). Local: .dev.vars; production: `wrangler secret put IP_HASH_SECRET`. */
  IP_HASH_SECRET?: string;
  /** SECRET (16+ characters). Encrypts gallery PINs (lib/secretbox.ts). `wrangler secret put GALLERY_SECRET`. */
  GALLERY_SECRET?: string;
  /** SECRET. Turnstile secret key (Cloudflare's test key locally; the studio's real key in production). */
  TURNSTILE_SECRET?: string;
  /** '1' = offline stand-in for Turnstile (local stack and tests only; ignored in production). */
  TURNSTILE_STUB?: string;
  /** Workers Rate Limiting bindings (requests a minute), required in production. Local dev and tests count in memory. */
  LIMIT_3?: RateLimit;
  LIMIT_5?: RateLimit;
  LIMIT_30?: RateLimit;
}

export const isDev = (env: Env) => env.ENV === 'development';

/** The Hono environment every route uses: bindings, plus what middleware puts on the request. */
export type AppEnv = {
  Bindings: Env;
  Variables: { adminId: string; events: EventBus<DomainEvents> };
};
