import { Hono } from 'hono';
import type { Env } from './env';

export function createApp() {
  const app = new Hono<{ Bindings: Env }>();

  app.get('/api/health', (c) => c.json({ ok: true }));

  app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not found' } }, 404));
  app.onError((err, c) => {
    console.error('unhandled', err);
    return c.json({ error: { code: 'internal', message: 'Something went wrong' } }, 500);
  });
  return app;
}
