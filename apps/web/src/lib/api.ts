import {
  categoriesResponse,
  publicSiteSchema,
  publicPackagesResponse,
  publicStoryDetailSchema,
  storiesResponse,
  testimonialsResponse,
  videosResponse,
  type PublicCategory,
  type PublicPackages,
  type PublicSite,
  type PublicStory,
  type PublicStoryDetail,
  type PublicTestimonial,
  type PublicVideo,
} from '@studio/shared';
import type { ZodType } from 'zod';

/**
 * Build-time client for GET /api/public/*.
 * Rule: an unreachable or misbehaving API must FAIL THE BUILD. Publishing an empty site because a fetch failed would
 * wipe the live site. Only a clean `200` with a valid body counts, and an empty list in a valid body is fine
 * (the pages render empty states).
 */
export class ApiBuildError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiBuildError';
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  fetchFn?: typeof fetch;
  /** Per attempt. Default 10 s. */
  timeoutMs?: number;
  /** Extra attempts after the first for network errors, timeouts, 5xx and 429. Default 2. */
  retries?: number;
  retryDelayMs?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createApiClient(opts: ApiClientOptions) {
  const baseUrl = opts.baseUrl.replace(/\/+$/, '');
  const fetchFn = opts.fetchFn ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const retries = opts.retries ?? 2;
  const retryDelayMs = opts.retryDelayMs ?? 500;

  async function get<T>(path: string, schema: ZodType<T>): Promise<T> {
    const url = `${baseUrl}/api/public${path}`;
    let lastError = 'unknown error';
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt > 0) await sleep(retryDelayMs * attempt);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        // The build must never be served from a cache.
        const res = await fetchFn(url, { headers: { 'Cache-Control': 'no-cache' }, signal: ctrl.signal });
        if (res.status === 200) {
          const text = await res.text();
          let body: unknown;
          try {
            body = JSON.parse(text);
          } catch {
            throw new ApiBuildError(`GET ${url} answered 200 but the body is not valid JSON`);
          }
          const parsed = schema.safeParse(body);
          if (!parsed.success) {
            throw new ApiBuildError(
              `GET ${url} returned an unexpected response: ${parsed.error.issues[0]?.path.join('.') || 'body'} ${parsed.error.issues[0]?.message ?? ''}`.trim(),
            );
          }
          return parsed.data;
        }
        lastError = `answered ${res.status}`;
        const transient = res.status >= 500 || res.status === 429;
        if (!transient) throw new ApiBuildError(`GET ${url} ${lastError} (expected 200)`);
      } catch (err) {
        if (err instanceof ApiBuildError) throw err;
        lastError = ctrl.signal.aborted
          ? `timed out after ${timeoutMs} ms`
          : `network error: ${(err as Error).message}`;
      } finally {
        clearTimeout(timer);
      }
    }
    throw new ApiBuildError(
      `GET ${url} failed after ${retries + 1} attempts (${lastError}). Refusing to build an empty site.`,
    );
  }

  return {
    config: { baseUrl, timeoutMs, retries },
    site: (): Promise<PublicSite> => get('/site', publicSiteSchema),
    categories: async (): Promise<PublicCategory[]> =>
      (await get('/categories', categoriesResponse)).categories,
    stories: async (q: { category?: string; featured?: boolean } = {}): Promise<PublicStory[]> => {
      const params = new URLSearchParams();
      if (q.category) params.set('category', q.category);
      if (q.featured) params.set('featured', '1');
      const qs = params.toString().replace(/\+/g, '%20');
      return (await get(`/stories${qs ? `?${qs}` : ''}`, storiesResponse)).stories;
    },
    story: (slug: string): Promise<PublicStoryDetail> =>
      get(`/stories/${encodeURIComponent(slug)}`, publicStoryDetailSchema),
    testimonials: async (): Promise<PublicTestimonial[]> =>
      (await get('/testimonials', testimonialsResponse)).testimonials,
    videos: async (): Promise<PublicVideo[]> => (await get('/videos', videosResponse)).videos,
    packages: (): Promise<PublicPackages> => get('/packages', publicPackagesResponse),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** Reads PUBLIC_API_URL (Astro: import.meta.env, Node: process.env). Fails fast with a message that says what to do. */
export function apiFromEnv(env: Record<string, string | undefined>): ApiClient {
  const raw = env.PUBLIC_API_URL?.trim();
  if (!raw) {
    throw new ApiBuildError(
      'PUBLIC_API_URL is not set. The site build reads its content from the API. ' +
        'Locally: PUBLIC_API_URL=http://127.0.0.1:8787 pnpm --filter web build (the rebuild watcher sets it for you). ' +
        'On Cloudflare Pages: add PUBLIC_API_URL to the build environment variables.',
    );
  }
  if (!/^https?:\/\/[^\s/]+/i.test(raw)) {
    throw new ApiBuildError(
      `PUBLIC_API_URL must be a full URL starting with http:// or https:// (got "${raw}").`,
    );
  }
  return createApiClient({ baseUrl: raw });
}
