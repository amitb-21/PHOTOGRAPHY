import { Hono } from 'hono';
import type { AppEnv } from './env';
import { ApiError, publicCache } from './lib/http';
import { authRoutes, originCheck } from './modules/auth';
import { createDomainBus } from './modules/events';
import { notificationsFromEnv } from './modules/notifications';
import { requireAdmin } from './modules/auth';
import { bookingsAdminRoutes, bookingsLiveRoutes } from './modules/bookings';
import { dashboardRoutes } from './modules/dashboard';
import { enquiriesAdminRoutes, enquiriesLiveRoutes } from './modules/enquiries';
import { galleriesAdminRoutes, galleriesLiveRoutes } from './modules/galleries';
import { orderingRoutes } from './modules/ordering';
import { paymentsLiveRoutes, paymentsRoutes } from './modules/payments';
import { packagesLiveRoutes, packagesPublicRoutes, packagesRoutes } from './modules/packages';
import { portfolioPublicRoutes, portfolioRoutes } from './modules/portfolio';
import { rebuildFromEnv, rebuildRoutes } from './modules/rebuild';
import { studioFromEnv, studioPublicRoutes, studioRoutes } from './modules/studio';
import { dev } from './routes/dev';

/**
 * The composition root: the one place that knows every module. It wires what happens in a request to what
 * should react to it (docs/ARCHITECTURE.md → Modules and events), then mounts each module's routes.
 */
export function createApp() {
  const app = new Hono<AppEnv>();

  // What happened in a request is announced on a bus; modules listen without knowing each other.
  app.use('*', async (c, next) => {
    const events = createDomainBus();
    const ctx = (() => {
      try {
        return c.executionCtx;
      } catch {
        return undefined; // no ExecutionContext (tests, scripts)
      }
    })();
    notificationsFromEnv(c.env).listen(events, ctx ? (p) => ctx.waitUntil(p) : undefined);
    events.on('site.changed', async () => {
      await rebuildFromEnv(c.env).request(ctx ? (p) => ctx.waitUntil(p) : undefined);
    });
    events.on('photo.deleted', ({ photoId }) => studioFromEnv(c.env, events).forgetPhoto(photoId));
    c.set('events', events);
    await next();
  });

  app.get('/api/health', (c) => c.json({ ok: true }));

  const pub = new Hono<AppEnv>();
  pub.use('*', publicCache);
  pub.route('/', studioPublicRoutes);
  pub.route('/', portfolioPublicRoutes);
  pub.route('/', packagesPublicRoutes);
  app.route('/api/public', pub);
  app.route('/api', packagesLiveRoutes);
  app.route('/api', paymentsLiveRoutes);
  app.route('/api', bookingsLiveRoutes);
  app.route('/api', enquiriesLiveRoutes);
  app.use('/api/galleries/*', originCheck);
  app.route('/api', galleriesLiveRoutes);

  // Admin responses are never cached anywhere (registered first so even early 401/403 answers get it).
  app.use('/api/admin/*', async (c, next) => {
    await next();
    c.res.headers.set('Cache-Control', 'no-store');
  });

  // Origin check applies to every mutating request under /api/admin (login and reset included).
  app.use('/api/admin/*', originCheck);
  app.route('/api/admin/auth', authRoutes);
  // Everything else under /api/admin needs a signed-in admin.
  const admin = new Hono<AppEnv>();
  admin.use('*', requireAdmin);
  admin.route('/', portfolioRoutes);
  admin.route('/', studioRoutes);
  admin.route('/', orderingRoutes);
  admin.route('/', packagesRoutes);
  admin.route('/', paymentsRoutes);
  admin.route('/', bookingsAdminRoutes);
  admin.route('/', rebuildRoutes);
  admin.route('/', dashboardRoutes);
  admin.route('/', enquiriesAdminRoutes);
  admin.route('/', galleriesAdminRoutes);
  app.route('/api/admin', admin);

  // Dev-only routes (/media/*, /api/dev/*) check ENV themselves and 404 outside development.
  app.route('/', dev);

  app.notFound((c) => c.json({ error: { code: 'COMMON_NOT_FOUND', message: 'Not found' } }, 404));
  app.onError((err, c) => {
    if (err instanceof ApiError) {
      for (const [k, v] of Object.entries(err.headers)) c.header(k, v);
      return c.json({ error: { code: err.code, message: err.message }, ...err.extra }, err.status);
    }
    console.error('unhandled', err);
    return c.json({ error: { code: 'COMMON_INTERNAL', message: 'Something went wrong' } }, 500);
  });
  return app;
}
