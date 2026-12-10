import { ENQUIRY_STATUSES, enquiryBody, enquiryStatusBody, type EnquiryStatus } from '@studio/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../../env';
import { parseBody } from '../../lib/http';
import { clientIp } from '../../lib/ratelimit';
import { enquiriesFromEnv } from './compose';

/** Public: the contact form. */
export const enquiriesLiveRoutes = new Hono<AppEnv>();
enquiriesLiveRoutes.post('/enquiries', async (c) => {
  const body = await parseBody(c, enquiryBody);
  return c.json(await enquiriesFromEnv(c.env, c.get('events')).send(body, clientIp(c.req.raw)), 201);
});

/** Admin (the caller mounts these behind the sign-in check). */
export const enquiriesAdminRoutes = new Hono<AppEnv>();
enquiriesAdminRoutes.get('/enquiries', async (c) => {
  const raw = c.req.query('status') ?? '';
  const status = (ENQUIRY_STATUSES as readonly string[]).includes(raw) ? (raw as EnquiryStatus) : undefined;
  return c.json(await enquiriesFromEnv(c.env, c.get('events')).list(status));
});
enquiriesAdminRoutes.patch('/enquiries/:id', async (c) => {
  const { status } = await parseBody(c, enquiryStatusBody);
  return c.json(await enquiriesFromEnv(c.env, c.get('events')).setStatus(c.req.param('id'), status));
});
