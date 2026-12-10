import { documentsFor } from './documents';
import { documentType } from '@studio/booking-core';
import type { Env } from '../../env';
import { systemClock, type Clock } from '../../lib/clock';
import { hashIp } from '../../lib/iphash';
import { attemptGuard, limiterFor, writeLimiter } from '../../lib/ratelimit';
import { turnstileFor, type Turnstile } from '../../lib/turnstile';
import type { DomainEvents, EventBus } from '../events';
import { packagesFromEnv } from '../packages';
import { paymentsFromEnv } from '../payments';
import { createAdminRepository } from './adminRepository';
import { createAdminService } from './adminService';
import { createReschedule } from './reschedule';
import { createBookingsRepository } from './repository';
import { createBookingsService } from './service';

/** The service wired to this Worker's database, prices and settings (tests may replace the clock or the human check). */
export const bookingsFromEnv = (
  env: Env,
  events: EventBus<DomainEvents>,
  parts: { clock?: Clock; turnstile?: Turnstile } = {},
) => {
  const clock = parts.clock ?? systemClock;
  const packages = packagesFromEnv(env, events, clock);
  const payments = paymentsFromEnv(env);
  return createBookingsService({
    repo: createBookingsRepository(env.DB),
    clock,
    events,
    turnstile: parts.turnstile ?? turnstileFor(env),
    bookingLimiter: writeLimiter(env, 'booking', () => clock.now().getTime()),
    quoteLimiter: writeLimiter(env, 'quote', () => clock.now().getTime()),
    hashIp: (ip) => hashIp(env.IP_HASH_SECRET ?? '', ip),
    priceSelection: (body) => packages.quote(body),
    terms: () => payments.bookingTerms(),
    viewLimiter: limiterFor(env, 'view'),
    payLimiter: writeLimiter(env, 'pay', () => clock.now().getTime()),
    changeLimiter: limiterFor(env, 'change'),
    phoneGuard: attemptGuard(env.DB, () => clock.now().getTime()),
    screenshotLimiter: writeLimiter(env, 'screenshot', () => clock.now().getTime()),
    instructions: (m, amount, ref) => payments.instructions(m, amount, ref),
    checkReference: (m, input) => payments.checkReference(m, input),
    bucket: env.PROOFS,
    bookingWindow: () => packages.bookingWindow(),
    documents: (id) => documentsFor(env.DB, id, async () => (await payments.refundContext()).studio),
  });
};

/** The owner's side wired to the Worker: same database, prices and settings, plus receipt numbering. */
export const bookingsAdminFromEnv = (
  env: Env,
  events: EventBus<DomainEvents>,
  clock: Clock = systemClock,
) => {
  const packages = packagesFromEnv(env, events, clock);
  const payments = paymentsFromEnv(env);
  return createAdminService({
    repo: createAdminRepository(env.DB),
    bookingsRepo: createBookingsRepository(env.DB),
    clock,
    events,
    receiptContext: () => payments.receiptContext(),
    refundContext: () => payments.refundContext(),
    documents: (id) => documentsFor(env.DB, id, async () => (await payments.refundContext()).studio),
    documentType,
    terms: () => payments.bookingTerms(),
    priceSelection: (body) => packages.quote(body, { admin: true }),
    hashIp: (ip) => hashIp(env.IP_HASH_SECRET ?? '', ip),
    random: (n) => crypto.getRandomValues(new Uint8Array(n)),
  });
};

export const rescheduleFromEnv = (env: Env, events: EventBus<DomainEvents>, clock: Clock = systemClock) =>
  createReschedule({ db: env.DB, clock, events });
