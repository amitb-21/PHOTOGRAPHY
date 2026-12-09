import { Hono } from 'hono';
import { createBookingBody, quoteRequestBody, submitPaymentBody } from '@studio/shared';
import type { AppEnv } from '../../env';
import { ApiError, parseBody } from '../../lib/http';
import { clientIp } from '../../lib/ratelimit';
import { bookingsFromEnv } from './compose';
import { SCREENSHOT_MAX_BYTES } from './service';

/** Admin routes (the caller mounts them behind the sign-in check). */
export const bookingsAdminRoutes = new Hono<AppEnv>();
/**
 * A payment screenshot. Only here, only with a session. Never inline: the type comes from what the server stored,
 * the browser may not guess another (nosniff), and the file is a download, not a page.
 */
bookingsAdminRoutes.get('/payments/:paymentId/screenshot', async (c) => {
  const s = await bookingsFromEnv(c.env, c.get('events')).screenshotOf(c.req.param('paymentId'));
  return new Response(s.body, {
    headers: {
      'Content-Type': s.type,
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `attachment; filename="${s.name}"`,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, no-store',
    },
  });
});

/** Live public routes (never cached). Customers do not log in: Turnstile, rate limits and the unpaid limit defend them. */
export const bookingsLiveRoutes = new Hono<AppEnv>();
bookingsLiveRoutes.use('*', async (c, next) => {
  await next();
  c.res.headers.set('Cache-Control', 'no-store');
});
bookingsLiveRoutes.post('/bookings', async (c) => {
  const body = await parseBody(c, createBookingBody);
  return c.json(await bookingsFromEnv(c.env, c.get('events')).create(body, clientIp(c.req.raw)), 201);
});
bookingsLiveRoutes.post('/quote-requests', async (c) => {
  const body = await parseBody(c, quoteRequestBody);
  return c.json(await bookingsFromEnv(c.env, c.get('events')).requestQuote(body, clientIp(c.req.raw)), 201);
});

bookingsLiveRoutes.get('/bookings/:code', async (c) =>
  c.json(await bookingsFromEnv(c.env, c.get('events')).view(c.req.param('code'), clientIp(c.req.raw))),
);
bookingsLiveRoutes.post('/bookings/:code/payments', async (c) => {
  const body = await parseBody(c, submitPaymentBody);
  return c.json(
    await bookingsFromEnv(c.env, c.get('events')).submitPayment(
      c.req.param('code'),
      body,
      clientIp(c.req.raw),
    ),
    201,
  );
});
/** The picture is the request body itself (no multipart). Its type is decided by its first bytes. */
bookingsLiveRoutes.put('/bookings/:code/payments/:paymentId/screenshot', async (c) => {
  const length = Number(c.req.header('Content-Length'));
  if (!c.req.header('Content-Length') || !Number.isFinite(length))
    throw new ApiError(411, 'BOOKINGS_LENGTH_REQUIRED', 'Content-Length is required');
  if (length > SCREENSHOT_MAX_BYTES)
    throw new ApiError(413, 'BOOKINGS_SCREENSHOT_TOO_LARGE', 'The picture must be 5 MB or smaller.');
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  return c.json(
    await bookingsFromEnv(c.env, c.get('events')).addScreenshot(
      c.req.param('code'),
      c.req.param('paymentId'),
      bytes,
      clientIp(c.req.raw),
    ),
  );
});
