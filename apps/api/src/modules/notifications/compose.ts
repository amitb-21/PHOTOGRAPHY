import type { Env } from '../../env';
import { systemClock, type Clock } from '../../lib/clock';
import { mailerFor, type Mailer } from '../../lib/email';
import { STALE_AFTER_HOURS } from '../bookings';
import { paymentsFromEnv } from '../payments';
import { createNotificationsRepository } from './repository';
import { createNotifications } from './service';

/** The first allowed origin that is not the API's own dev port is not a reliable site address, so `SITE_URL` is its own setting. */
const siteOf = (env: Env) => (env.SITE_URL ?? env.ALLOWED_ORIGINS.split(',')[0] ?? '').replace(/\/$/, '');

export const notificationsFromEnv = (env: Env, parts: { mailer?: Mailer; clock?: Clock } = {}) =>
  createNotifications({
    repo: createNotificationsRepository(env.DB),
    mailer: parts.mailer ?? mailerFor(env),
    instructions: (method, amount, reference) => paymentsFromEnv(env).instructions(method, amount, reference),
    siteUrl: siteOf(env),
    adminUrl: `${siteOf(env)}/admin`,
    clock: parts.clock ?? systemClock,
    staleHours: STALE_AFTER_HOURS,
  });
