import { Hono } from 'hono';
import { createBookingBody, quoteRequestBody } from '@studio/shared';
import type { AppEnv } from '../../env';
import { parseBody } from '../../lib/http';
import { clientIp } from '../../lib/ratelimit';
import { bookingsFromEnv } from './compose';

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
