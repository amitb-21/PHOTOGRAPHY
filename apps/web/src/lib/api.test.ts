import { describe, expect, it, vi } from 'vitest';
import { ApiBuildError, apiFromEnv, createApiClient } from './api';

const BASE = 'https://api.example.test';
const photo = {
  id: 'p1',
  width: 2048,
  height: 1365,
  alt: '',
  src: '/media/photos/p1-1280.webp',
  srcset: '',
  focalX: 0.5,
  focalY: 0.35,
  chapter: null,
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fast = { timeoutMs: 40, retries: 2, retryDelayMs: 0 };

const site = {
  studioName: 'Aarambh Studio',
  tagline: '',
  address: '',
  phone: '',
  email: '',
  whatsapp: '',
  instagram: '',
  aboutTitle: '',
  aboutBody: '',
  mapsUrl: '',
  aboutPhoto: null,
  mediaBase: '/media',
};
const story = {
  id: 's1',
  title: 'T',
  slug: 't',
  venue: null,
  eventDate: null,
  description: null,
  featured: false,
  category: { slug: 'weddings', name: 'Weddings' },
  photoCount: 1,
  cover: photo,
};

describe('request shape', () => {
  it('sends Cache-Control: no-cache on every endpoint', async () => {
    const seen: { url: string; cc: string | null }[] = [];
    const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      seen.push({ url: u, cc: new Headers(init?.headers).get('Cache-Control') });
      if (u.endsWith('/site')) return json(site);
      if (u.endsWith('/categories')) return json({ categories: [] });
      if (u.includes('/stories/')) return json({ ...story, photos: [photo], videos: [] });
      if (u.includes('/stories')) return json({ stories: [] });
      if (u.endsWith('/testimonials')) return json({ testimonials: [] });
      return json({ videos: [] });
    });
    const api = createApiClient({ baseUrl: BASE, fetchFn: fetchFn as typeof fetch, ...fast });
    await api.site();
    await api.categories();
    await api.stories();
    await api.stories({ category: 'weddings', featured: true });
    await api.story('t');
    await api.testimonials();
    await api.videos();
    expect(seen).toHaveLength(7);
    for (const s of seen) expect(s.cc, s.url).toBe('no-cache');
  });
  it('builds URLs under /api/public, tolerates a trailing slash, and encodes query/slug', async () => {
    const urls: string[] = [];
    const fetchFn = (async (url: string | URL | Request) => {
      urls.push(String(url));
      return String(url).includes('/stories/')
        ? json({ ...story, photos: [], videos: [] })
        : json({ stories: [] });
    }) as typeof fetch;
    const api = createApiClient({ baseUrl: BASE + '/', fetchFn, ...fast });
    await api.stories({ category: 'pre wedding', featured: true });
    await api.story('a/b c');
    expect(urls[0]).toBe(`${BASE}/api/public/stories?category=pre%20wedding&featured=1`);
    expect(urls[1]).toBe(`${BASE}/api/public/stories/a%2Fb%20c`);
  });
});

describe('empty is fine', () => {
  it('200 with empty lists returns empty arrays (the site renders empty states)', async () => {
    const fetchFn = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith('/categories')) return json({ categories: [] });
      if (u.includes('/stories')) return json({ stories: [] });
      if (u.endsWith('/testimonials')) return json({ testimonials: [] });
      return json({ videos: [] });
    }) as typeof fetch;
    const api = createApiClient({ baseUrl: BASE, fetchFn, ...fast });
    expect(await api.categories()).toEqual([]);
    expect(await api.stories()).toEqual([]);
    expect(await api.testimonials()).toEqual([]);
    expect(await api.videos()).toEqual([]);
  });
});

describe('failures fail the build (never publish an empty site)', () => {
  it('network error: retries twice (3 attempts) then throws', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const api = createApiClient({ baseUrl: BASE, fetchFn: fetchFn as unknown as typeof fetch, ...fast });
    await expect(api.categories()).rejects.toThrow(ApiBuildError);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });
  it('network error that recovers on a retry succeeds', async () => {
    let n = 0;
    const fetchFn = (async () => {
      if (++n < 3) throw new TypeError('fetch failed');
      return json({ categories: [] });
    }) as typeof fetch;
    const api = createApiClient({ baseUrl: BASE, fetchFn, ...fast });
    expect(await api.categories()).toEqual([]);
    expect(n).toBe(3);
  });
  it('timeout: an unanswered request is aborted, retried twice, then throws', async () => {
    const fetchFn = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_res, rej) => {
          init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
        }),
    );
    const api = createApiClient({ baseUrl: BASE, fetchFn: fetchFn as unknown as typeof fetch, ...fast });
    await expect(api.site()).rejects.toThrow(/timed out/i);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });
  it('the default timeout is about 10 s with 2 retries', () => {
    const api = createApiClient({ baseUrl: BASE, fetchFn: (async () => json({})) as typeof fetch });
    expect(api.config).toMatchObject({ timeoutMs: 10_000, retries: 2 });
  });
  it('5xx: retried, then throws with the status', async () => {
    const fetchFn = vi.fn(async () => json({ error: { code: 'internal', message: 'x' } }, 500));
    const api = createApiClient({ baseUrl: BASE, fetchFn: fetchFn as unknown as typeof fetch, ...fast });
    await expect(api.stories()).rejects.toThrow(/500/);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });
  it('429 is treated like a transient failure; 4xx (404) fails at once without retrying', async () => {
    const f429 = vi.fn(async () => json({}, 429));
    await expect(
      createApiClient({ baseUrl: BASE, fetchFn: f429 as unknown as typeof fetch, ...fast }).site(),
    ).rejects.toThrow(/429/);
    expect(f429).toHaveBeenCalledTimes(3);
    const f404 = vi.fn(async () => json({ error: { code: 'PORTFOLIO_NOT_FOUND', message: 'nope' } }, 404));
    await expect(
      createApiClient({ baseUrl: BASE, fetchFn: f404 as unknown as typeof fetch, ...fast }).story('gone'),
    ).rejects.toThrow(/404/);
    expect(f404).toHaveBeenCalledTimes(1);
  });
  it('any other non-200 (204, 301, 304) throws', async () => {
    for (const status of [204, 301, 304]) {
      const fetchFn = (async () => new Response(null, { status })) as typeof fetch;
      await expect(
        createApiClient({ baseUrl: BASE, fetchFn, ...fast }).site(),
        String(status),
      ).rejects.toThrow(ApiBuildError);
    }
  });
  it('a 200 that is not JSON, or has the wrong shape, throws', async () => {
    const html = (async () => new Response('<html>Pages error</html>', { status: 200 })) as typeof fetch;
    await expect(createApiClient({ baseUrl: BASE, fetchFn: html, ...fast }).site()).rejects.toThrow(
      /not valid JSON/i,
    );
    const wrong = (async () => json({ categories: 'nope' })) as typeof fetch;
    await expect(createApiClient({ baseUrl: BASE, fetchFn: wrong, ...fast }).categories()).rejects.toThrow(
      /unexpected response/i,
    );
    const missing = (async () => json({})) as typeof fetch;
    await expect(createApiClient({ baseUrl: BASE, fetchFn: missing, ...fast }).stories()).rejects.toThrow(
      /unexpected response/i,
    );
  });
  it('errors say which URL failed', async () => {
    const fetchFn = (async () => json({}, 500)) as typeof fetch;
    await expect(createApiClient({ baseUrl: BASE, fetchFn, ...fast }).videos()).rejects.toThrow(
      `${BASE}/api/public/videos`,
    );
  });
});

describe('PUBLIC_API_URL', () => {
  it('fails fast with a clear message when missing or blank', () => {
    expect(() => apiFromEnv({})).toThrow(/PUBLIC_API_URL is not set/);
    expect(() => apiFromEnv({ PUBLIC_API_URL: '   ' })).toThrow(/PUBLIC_API_URL is not set/);
  });
  it('rejects a value that is not an http(s) URL', () => {
    expect(() => apiFromEnv({ PUBLIC_API_URL: 'api.example.test' })).toThrow(/must be a full URL/);
    expect(() => apiFromEnv({ PUBLIC_API_URL: 'ftp://x' })).toThrow(/must be a full URL/);
  });
  it('accepts a valid URL', () => {
    expect(apiFromEnv({ PUBLIC_API_URL: 'http://127.0.0.1:8787' }).config.baseUrl).toBe(
      'http://127.0.0.1:8787',
    );
  });
  it('the error message tells you what to do, locally and on Pages', () => {
    expect(() => apiFromEnv({})).toThrow(/--filter web build/);
    expect(() => apiFromEnv({})).toThrow(/Cloudflare Pages/);
  });
});
