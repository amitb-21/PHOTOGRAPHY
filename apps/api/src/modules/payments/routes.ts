import { Hono } from 'hono';
import { paymentSettingsInput } from '@studio/shared';
import type { AppEnv } from '../../env';
import { parseBody } from '../../lib/http';
import { paymentsFromEnv } from './compose';

/** Admin routes (the caller mounts them behind the sign-in check). */
export const paymentsRoutes = new Hono<AppEnv>();
paymentsRoutes.get('/payment-settings', async (c) => c.json(await paymentsFromEnv(c.env).settings()));
paymentsRoutes.put('/payment-settings', async (c) => {
  const svc = paymentsFromEnv(c.env);
  await svc.save(await parseBody(c, paymentSettingsInput));
  return c.json(await svc.settings());
});

/** Live public routes (never cached): the booking page reads these. */
export const paymentsLiveRoutes = new Hono<AppEnv>();
paymentsLiveRoutes.get('/payment-options', async (c) => {
  c.header('Cache-Control', 'no-store');
  return c.json(await paymentsFromEnv(c.env).publicOptions());
});
