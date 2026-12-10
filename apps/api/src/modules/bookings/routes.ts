import { isDay } from '@studio/booking-core';
import { Hono, type Context } from 'hono';
import {
  adjustmentBody,
  adminCreateBookingBody,
  cancelApproveBody,
  refundPaidBody,
  advanceBody,
  cancelBody,
  cashPaymentBody,
  teamAssignBody,
  adminRescheduleBody,
  createBookingBody,
  quoteRequestBody,
  rejectPaymentBody,
  rescheduleBody,
  submitPaymentBody,
} from '@studio/shared';
import type { AppEnv } from '../../env';
import { ApiError, parseBody } from '../../lib/http';
import { clientIp } from '../../lib/ratelimit';
import { bookingsAdminFromEnv, rescheduleFromEnv, bookingsFromEnv } from './compose';
import { SCREENSHOT_MAX_BYTES } from './service';

/** Admin routes (the caller mounts them behind the sign-in check). */
export const bookingsAdminRoutes = new Hono<AppEnv>();
/** Optional `from` and `to` days from the address; anything that is not a real day is refused. */
function dayRange(q: Record<string, string>) {
  for (const d of [q.from, q.to])
    if (d && !isDay(d)) throw new ApiError(400, 'COMMON_BAD_REQUEST', 'Dates must look like 2027-01-31.');
  return { from: q.from || undefined, to: q.to || undefined };
}
const admin = (c: Context<AppEnv>) => bookingsAdminFromEnv(c.env, c.get('events'));

bookingsAdminRoutes.get('/payments/queue', async (c) => c.json({ items: await admin(c).queue() }));
bookingsAdminRoutes.post('/payments/:paymentId/verify', async (c) =>
  c.json(await admin(c).verifyPayment(c.req.param('paymentId'), c.get('adminId'))),
);
bookingsAdminRoutes.post('/payments/:paymentId/reject', async (c) => {
  const body = await parseBody(c, rejectPaymentBody);
  return c.json(await admin(c).rejectPayment(c.req.param('paymentId'), body.reason, c.get('adminId')));
});
bookingsAdminRoutes.get('/bookings', async (c) => {
  const q = c.req.query();
  const limit = Math.min(100, Math.max(1, Number(q.limit) || 50));
  const offset = Math.max(0, Number(q.offset) || 0);
  return c.json(
    await admin(c).list({
      status: q.status || undefined,
      q: q.q?.trim() || undefined,
      payment: q.payment || undefined,
      ...dayRange(q),
      limit,
      offset,
    }),
  );
});
bookingsAdminRoutes.get('/payments', async (c) => {
  const q = c.req.query();
  const limit = Math.min(200, Math.max(1, Number(q.limit) || 50));
  const offset = Math.max(0, Number(q.offset) || 0);
  return c.json(await admin(c).ledger({ status: q.status || undefined, ...dayRange(q), limit, offset }));
});
bookingsAdminRoutes.post('/bookings', async (c) =>
  c.json(await admin(c).createBooking(await parseBody(c, adminCreateBookingBody)), 201),
);
bookingsAdminRoutes.get('/bookings/:id', async (c) => c.json(await admin(c).detail(c.req.param('id'))));
bookingsAdminRoutes.patch('/booking-days/:id', async (c) => {
  const body = await parseBody(c, teamAssignBody);
  return c.json(await admin(c).assignTeam(c.req.param('id'), body.teamId));
});
bookingsAdminRoutes.post('/bookings/:id/reschedule', async (c) => {
  const body = await parseBody(c, adminRescheduleBody);
  const move = rescheduleFromEnv(c.env, c.get('events'));
  return c.json(await move(c.req.param('id'), body, c.get('adminId')));
});
bookingsAdminRoutes.post('/bookings/:id/balance-reminder', async (c) =>
  c.json(await admin(c).balanceReminder(c.req.param('id'))),
);
bookingsAdminRoutes.post('/bookings/:id/complete', async (c) =>
  c.json(await admin(c).markCompleted(c.req.param('id'))),
);
bookingsAdminRoutes.get('/bookings/:id/documents', async (c) =>
  c.json(await admin(c).documents(c.req.param('id'))),
);
bookingsAdminRoutes.post('/bookings/:id/cash', async (c) =>
  c.json(
    await admin(c).recordCash(c.req.param('id'), await parseBody(c, cashPaymentBody), c.get('adminId')),
    201,
  ),
);
bookingsAdminRoutes.post('/bookings/:id/adjustments', async (c) =>
  c.json(await admin(c).adjust(c.req.param('id'), await parseBody(c, adjustmentBody), c.get('adminId'))),
);
bookingsAdminRoutes.put('/bookings/:id/advance', async (c) =>
  c.json(await admin(c).setAdvance(c.req.param('id'), await parseBody(c, advanceBody), c.get('adminId'))),
);
bookingsAdminRoutes.get('/cancellation-requests', async (c) => c.json(await admin(c).cancellationRequests()));
bookingsAdminRoutes.post('/bookings/:id/cancel', async (c) => {
  const body = await parseBody(c, cancelApproveBody);
  return c.json(await admin(c).cancel(c.req.param('id'), body, c.get('adminId')));
});
bookingsAdminRoutes.post('/bookings/:id/cancel/decline', async (c) =>
  c.json(await admin(c).declineCancellation(c.req.param('id'))),
);
bookingsAdminRoutes.get('/refunds', async (c) => c.json(await admin(c).refunds(c.req.query('status'))));
bookingsAdminRoutes.post('/refunds/:id/paid', async (c) => {
  const body = await parseBody(c, refundPaidBody);
  return c.json(await admin(c).markRefunded(c.req.param('id'), body));
});
bookingsAdminRoutes.get('/reschedule-requests', async (c) =>
  c.json(await admin(c).rescheduleRequests(c.req.query('status') ?? 'open')),
);
bookingsAdminRoutes.post('/reschedule-requests/:id/decline', async (c) =>
  c.json(await admin(c).declineReschedule(c.req.param('id'))),
);
bookingsAdminRoutes.get('/quote-requests', async (c) =>
  c.json({ items: await admin(c).quoteRequests(c.req.query('status') || undefined) }),
);
bookingsAdminRoutes.post('/quote-requests/:id/decline', async (c) => {
  await admin(c).declineQuoteRequest(c.req.param('id'));
  return c.json({ ok: true });
});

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
bookingsLiveRoutes.get('/bookings/:code/documents', async (c) =>
  c.json(await bookingsFromEnv(c.env, c.get('events')).documents(c.req.param('code'), clientIp(c.req.raw))),
);
bookingsLiveRoutes.post('/bookings/:code/cancel', async (c) => {
  const body = await parseBody(c, cancelBody);
  return c.json(
    await bookingsFromEnv(c.env, c.get('events')).cancel(c.req.param('code'), body, clientIp(c.req.raw)),
  );
});
bookingsLiveRoutes.post('/bookings/:code/reschedule-requests', async (c) => {
  const body = await parseBody(c, rescheduleBody);
  return c.json(
    await bookingsFromEnv(c.env, c.get('events')).requestReschedule(
      c.req.param('code'),
      body,
      clientIp(c.req.raw),
    ),
    201,
  );
});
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
