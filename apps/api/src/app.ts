import { Hono } from 'hono';
import type { Env } from './env';
import { auth } from './routes/auth';
import { dev } from './routes/dev';
import { live } from './routes/live';
import { adminApi } from './routes/admin';
import { publicApi } from './routes/public';
import { originCheck } from './lib/session';

export function createApp() {
  const app = new Hono<{ Bindings: Env }>();

  app.get('/api/health', (c) => c.json({ ok: true }));

  app.route('/api/public', publicApi);
  app.route('/api', live);

  // Admin responses are never cached anywhere (registered first so even early 401/403 answers get it).
  app.use('/api/admin/*', async (c, next) => {
    await next();
    c.res.headers.set('Cache-Control', 'no-store');
  });

  // Origin check applies to every mutating request under /api/admin (login and reset included).
  app.use('/api/admin/*', originCheck);
  app.route('/api/admin/auth', auth);
  app.route('/api/admin', adminApi);

  // Dev-only routes (/media/*, /api/dev/*) check ENV themselves and 404 outside development.
  app.route('/', dev);

  app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not found' } }, 404));
  app.onError((err, c) => {
    console.error('unhandled', err);
    return c.json({ error: { code: 'internal', message: 'Something went wrong' } }, 500);
  });
  return app;
}
