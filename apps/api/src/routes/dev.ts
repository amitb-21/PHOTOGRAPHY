import { Hono, type MiddlewareHandler } from 'hono';
import { type Env, isDev } from '../env';
import { MAX_ITERATIONS, hashPassword } from '../modules/auth';
import { outbox } from '../lib/email';

/** Mounted only when ENV === 'development'. In any other config these paths 404 (tested). */
export const dev = new Hono<{ Bindings: Env }>();

const devOnly: MiddlewareHandler<{ Bindings: Env }> = async (c, next) =>
  isDev(c.env) ? next() : c.notFound();
dev.use('/api/dev/*', devOnly);
dev.use('/media/*', devOnly);

dev.get('/api/dev/outbox', (c) => c.json(outbox));

/** Times PBKDF2 at several costs. Local clocks freeze during CPU work in workerd, so also run on a deployed Worker. */
dev.get('/api/dev/pbkdf2-bench', async (c) => {
  const results: { iterations: number; ms: number }[] = [];
  for (const n of [10_000, 25_000, 50_000, MAX_ITERATIONS]) {
    const t0 = performance.now();
    await hashPassword('benchmark-password', n);
    results.push({ iterations: n, ms: Math.round((performance.now() - t0) * 10) / 10 });
  }
  return c.json({ note: 'wall-clock ms; includes WebCrypto thread time', results });
});

/** Stands in for the gallery bucket's own domain, with the headers production adds there. */
dev.get('/media/g/:file', async (c) => {
  const key = c.req.param('file');
  if (!/^[A-Za-z0-9_-]{32}-(2048|400)\.webp$/.test(key)) return c.notFound();
  const obj = await c.env.GALLERY.get(key);
  if (!obj) return c.notFound();
  return new Response(obj.body, {
    headers: {
      'Content-Type': 'image/webp',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'public, max-age=86400',
    },
  });
});

dev.get('/media/*', async (c) => {
  const key = decodeURIComponent(c.req.path.replace(/^\/media\//, ''));
  if (!/^photos\/[A-Za-z0-9_-]{21}-(640|960|1280|2048)\.webp$/.test(key)) return c.notFound();
  const obj = await c.env.BUCKET.get(key);
  if (!obj) return c.notFound();
  return new Response(obj.body, {
    headers: {
      'Content-Type': 'image/webp',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
});
