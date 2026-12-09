import { checkQuote, generateBookingCode } from '@studio/booking-core';
import type { CreateBookingBody, QuoteRequestBody } from '@studio/shared';
import { nanoid } from 'nanoid';
import type { Clock } from '../../lib/clock';
import { ApiError } from '../../lib/http';
import type { Limiter } from '../../lib/ratelimit';
import type { Turnstile } from '../../lib/turnstile';
import type { DomainEvents, EventBus } from '../events';
import {
  BOOKINGS_HUMAN_CHECK_FAILED,
  BOOKINGS_METHOD_UNAVAILABLE,
  BOOKINGS_PRICE_CHANGED,
  BOOKINGS_QUOTE_NEEDED,
  BOOKINGS_RATE_LIMITED,
  BOOKINGS_SLOT_TAKEN,
  BOOKINGS_TOO_MANY_UNPAID,
} from './errors';
import type { BookingsRepository, PlannedBooking } from './repository';

/** The two things this module needs from the packages and payments modules (wired in compose.ts, mocked in tests). */
export interface PricedSelection {
  priceVersion: number;
  package: { id: string; name: string; tierId: string; basePrice: number };
  estimate: {
    lines: { key: string; label: string; detail: string; amount: number }[];
    total: number;
    advanceDue: number;
    hours: number;
    travelQuoted: boolean;
  };
  advance: { mode: 'percent' | 'fixed'; value: number };
  addons: { id: string; name: string; qty: number; unitPrice: number; lineTotal: number }[];
  travelZone: string | null;
  dates: string[];
}
export interface BookingTerms {
  methods: readonly string[];
  holdHours: Record<string, number>;
  refundPolicy: unknown;
  bookingPrefix: string;
}

export interface BookingsServiceDeps {
  repo: BookingsRepository;
  clock: Clock;
  events: EventBus<DomainEvents>;
  turnstile: Turnstile;
  bookingLimiter: Limiter;
  quoteLimiter: Limiter;
  hashIp: (ip: string) => Promise<string>;
  priceSelection: (body: CreateBookingBody) => Promise<PricedSelection>;
  terms: () => Promise<BookingTerms>;
  random?: (n: number) => Uint8Array;
}

/** Most bookings still waiting for their first payment, for one phone number or one visitor. */
export const MAX_UNPAID = 2;

const cryptoRandom = (n: number) => crypto.getRandomValues(new Uint8Array(n));

export function createBookingsService(deps: BookingsServiceDeps) {
  const { repo, clock, events, turnstile } = deps;
  const random = deps.random ?? cryptoRandom;

  async function gate(limiter: Limiter, ip: string, token: string) {
    const hit = await limiter.hit(ip);
    if (!hit.ok)
      throw new ApiError(
        429,
        BOOKINGS_RATE_LIMITED,
        'Too many requests from this connection. Please wait a little and try again.',
        { retryAfter: hit.retryAfter },
        { 'Retry-After': String(hit.retryAfter) },
      );
    if (!(await turnstile.verify(token, ip)))
      throw new ApiError(403, BOOKINGS_HUMAN_CHECK_FAILED, 'The human check did not pass. Please try again.');
  }

  return {
    /** A customer books: price check, limits, then the dates are held in one batch. */
    async create(body: CreateBookingBody, ip: string) {
      await gate(deps.bookingLimiter, ip, body.turnstileToken);
      const now = clock.now();
      const terms = await deps.terms();
      if (!terms.methods.includes(body.method))
        throw new ApiError(
          400,
          BOOKINGS_METHOD_UNAVAILABLE,
          'That way of paying is not available. Please choose another.',
        );
      const q = await deps.priceSelection(body);
      if (q.estimate.travelQuoted)
        throw new ApiError(
          400,
          BOOKINGS_QUOTE_NEEDED,
          'Travel to that place is quoted by the studio. Please send a custom quote request instead.',
        );
      const check = checkQuote(
        { priceVersion: body.priceVersion, expectedTotal: body.expectedTotal },
        { priceVersion: q.priceVersion, total: q.estimate.total },
      );
      if (!check.ok)
        throw new ApiError(
          409,
          BOOKINGS_PRICE_CHANGED,
          'The price changed while you were booking. Please check the new price.',
          { priceVersion: q.priceVersion, total: q.estimate.total, advanceDue: q.estimate.advanceDue },
        );

      const ipHash = await deps.hashIp(ip);
      const tooMany = new ApiError(
        409,
        BOOKINGS_TOO_MANY_UNPAID,
        `You already have ${MAX_UNPAID} bookings waiting for payment. Please pay for one, or wait for it to expire, before booking another.`,
      );
      if ((await repo.unpaidCount({ phone: body.customer.phone }, now)) >= MAX_UNPAID) throw tooMany;
      if ((await repo.unpaidCount({ ipHash }, now)) >= MAX_UNPAID) throw tooMany;

      const holdHours = terms.holdHours[body.method] ?? 24;
      const holdExpiresAt = new Date(now.getTime() + holdHours * 3_600_000).toISOString();
      const existing = await repo.customerByContact(body.customer.phone, body.customer.email);
      const id = nanoid();
      const plan: PlannedBooking = {
        id,
        code: '',
        customer: {
          id: existing?.id ?? nanoid(),
          isNew: !existing,
          name: body.customer.name,
          phone: body.customer.phone,
          email: body.customer.email,
        },
        packageId: q.package.id,
        packagePrice: q.package.basePrice,
        priceVersion: q.priceVersion,
        total: q.estimate.total,
        advanceDue: q.estimate.advanceDue,
        advanceMode: q.advance.mode,
        advanceValue: q.advance.value,
        method: body.method,
        holdExpiresAt,
        refundPolicySnapshot: JSON.stringify(terms.refundPolicy),
        source: 'public',
        quoteRequestId: null,
        linesSnapshot: JSON.stringify(q.estimate.lines),
        ipHash,
        notes: null,
        tierId: q.package.tierId,
        hours: q.estimate.hours,
        dates: [...q.dates].sort(),
        addons: [
          ...q.addons.map((a) => ({ ...a, id: a.id as string | null, travelZone: null as string | null })),
          ...(q.travelZone
            ? q.estimate.lines
                .filter((l) => l.key === 'travel')
                .map((l) => ({
                  id: null,
                  name: `Travel: ${q.travelZone}`,
                  qty: 1,
                  unitPrice: l.amount,
                  lineTotal: l.amount,
                  travelZone: q.travelZone,
                }))
            : []),
        ],
      };

      for (let attempt = 0; attempt < 4; attempt++) {
        plan.code = generateBookingCode(terms.bookingPrefix, random);
        const res = await repo.place(plan, now);
        if (res.ok) {
          await events.emit('booking.created', { bookingId: id });
          return {
            code: plan.code,
            status: 'pending_payment' as const,
            method: body.method,
            total: plan.total,
            advanceDue: plan.advanceDue,
            holdExpiresAt,
            dates: plan.dates,
          };
        }
        if (res.reason === 'slot_taken')
          throw new ApiError(
            409,
            BOOKINGS_SLOT_TAKEN,
            'Sorry, one of those dates was just taken. Please choose other dates.',
            { dates: await repo.fullDates(plan.tierId, plan.dates, now) },
          );
        // code_taken: a one-in-a-billion clash; try another code
      }
      throw new ApiError(500, 'COMMON_INTERNAL', 'Could not create a booking code. Please try again.');
    },

    /** "Request a custom quote": stored for the owner; nothing is held and nothing is paid. */
    async requestQuote(body: QuoteRequestBody, ip: string) {
      await gate(deps.quoteLimiter, ip, body.turnstileToken);
      const id = nanoid();
      await repo.insertQuoteRequest({
        id,
        name: body.name,
        phone: body.phone,
        email: body.email,
        eventType: body.eventType,
        dates: [...new Set(body.dates)].sort(),
        location: body.location,
        notes: body.notes,
        ipHash: await deps.hashIp(ip),
      });
      await events.emit('quote.requested', { quoteRequestId: id });
      return { ok: true as const };
    },

    /** Hourly: holds that ran out release their dates. */
    expireHolds: () => repo.expireHolds(clock.now()),
  };
}
export type BookingsService = ReturnType<typeof createBookingsService>;
