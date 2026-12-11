import type { Clock } from '../../lib/clock';
import type { Mailer } from '../../lib/email';
import type { DomainEvents, EventBus } from '../events';
import type { NotificationsRepository } from './repository';
import * as t from './templates';

export interface NotificationsDeps {
  repo: NotificationsRepository;
  mailer: Mailer;
  /** How to pay an amount by one method, or null when that method is off. */
  instructions: (methodId: string, amount: number, reference: string) => Promise<t.HowToPay | null>;
  /** Where the public site lives, for the customer's booking link. */
  siteUrl: string;
  /** Where the admin lives, for the owner's links. */
  adminUrl: string;
  clock: Clock;
  /** How long a payment may wait before the owner is reminded. */
  staleHours: number;
}

/**
 * Email for what happens to bookings. Listens on the event bus; a failing email is logged and never fails the
 * request that caused it. `defer` lets a Worker send after the response (ctx.waitUntil); without it (tests, scripts)
 * the listener finishes before the emitter continues.
 */
export function createNotifications(deps: NotificationsDeps) {
  const { repo, mailer, clock } = deps;

  async function send(kind: string, to: string[], mail: t.Mail) {
    for (const address of to.filter(Boolean)) {
      try {
        await mailer.send({ to: address, ...mail });
      } catch (err) {
        // never the address or the text: only which mail and why
        console.error(`mail "${kind}" failed:`, err instanceof Error ? err.message : err);
      }
    }
  }

  async function facts(bookingId: string) {
    const [b, days, studio] = await Promise.all([
      repo.booking(bookingId),
      repo.days(bookingId),
      repo.studio(),
    ]);
    if (!b) return null;
    const facts: t.BookingFacts = {
      code: b.code,
      studio: studio.name,
      customerName: b.customerName,
      packageName: b.packageName,
      days,
      total: b.total,
      advanceDue: b.advanceDue,
      link: `${deps.siteUrl}/booking/?c=${encodeURIComponent(b.code)}`,
    };
    return { b, facts, owner: studio.ownerEmails, adminLink: `${deps.adminUrl}/bookings/${b.id}` };
  }

  return {
    listen(events: EventBus<DomainEvents>, defer?: (p: Promise<unknown>) => void) {
      // Run now (tests) or after the response (Worker); either way errors stay inside `send`.
      const run = (work: () => Promise<void>) => {
        const p = work();
        if (defer) defer(p);
        else return p;
      };
      const adjusted = new Set<string>(); // an adjustment mail already tells about the advance

      events.on('booking.created', ({ bookingId }) =>
        run(async () => {
          const f = await facts(bookingId);
          if (!f) return;
          // a payment setting that cannot be read leaves the mail with the link only
          const pay = f.b.paymentMethod
            ? await deps.instructions(f.b.paymentMethod, f.b.advanceDue, f.b.code).catch(() => null)
            : null;
          await send('booking.created', [f.b.customerEmail], t.bookingHeld(f.facts, f.b.holdExpiresAt, pay));
          await send(
            'booking.created.owner',
            f.owner,
            t.ownerNewBooking(f.facts, f.adminLink, f.b.source === 'admin'),
          );
        }),
      );
      events.on('quote.requested', ({ quoteRequestId }) =>
        run(async () => {
          const [q, studio] = await Promise.all([repo.quoteRequest(quoteRequestId), repo.studio()]);
          if (q)
            await send(
              'quote.requested',
              studio.ownerEmails,
              t.ownerQuoteRequest(q, `${deps.adminUrl}/quotes`),
            );
        }),
      );
      events.on('enquiry.received', ({ enquiryId }) =>
        run(async () => {
          const [e, studio] = await Promise.all([repo.enquiry(enquiryId), repo.studio()]);
          if (e)
            await send(
              'enquiry.received',
              studio.ownerEmails,
              t.ownerEnquiry(e, `${deps.adminUrl}/enquiries`),
            );
        }),
      );
      events.on('payment.submitted', ({ bookingId, paymentId }) =>
        run(async () => {
          const [f, p] = await Promise.all([facts(bookingId), repo.payment(paymentId)]);
          if (f && p)
            await send('payment.submitted', f.owner, t.ownerPaymentToCheck(f.facts, p.amount, f.adminLink));
        }),
      );
      events.on('payment.rejected', ({ bookingId, reason }) =>
        run(async () => {
          const f = await facts(bookingId);
          if (f) await send('payment.rejected', [f.b.customerEmail], t.paymentRejected(f.facts, reason));
        }),
      );
      events.on('payment.verified', ({ bookingId, paymentId }) =>
        run(async () => {
          // the first payment is announced as "confirmed"; a later one (the balance) gets its own receipt mail
          const [f, p] = await Promise.all([facts(bookingId), repo.payment(paymentId)]);
          if (f && p && p.kind === 'balance')
            await send(
              'payment.verified',
              [f.b.customerEmail],
              t.paymentReceived(f.facts, p.amount, p.receiptNumber),
            );
        }),
      );
      events.on('booking.confirmed', ({ bookingId }) =>
        run(async () => {
          const f = await facts(bookingId);
          if (f)
            await send(
              'booking.confirmed',
              [f.b.customerEmail],
              t.bookingConfirmed(f.facts, await repo.firstReceipt(bookingId)),
            );
        }),
      );
      events.on('booking.adjusted', ({ bookingId }) =>
        run(async () => {
          adjusted.add(bookingId);
          const f = await facts(bookingId);
          if (f) await send('booking.adjusted', [f.b.customerEmail], t.bookingAdjusted(f.facts, true));
        }),
      );
      events.on('gallery.submitted', ({ galleryId, bookingId, ...v }) =>
        run(async () => {
          const f = await facts(bookingId);
          if (!f) return;
          await send('gallery.submitted', [f.b.customerEmail], t.selectionReceived(f.facts, v));
          if (!v.byStudio)
            await send(
              'gallery.submitted',
              f.owner,
              t.ownerSelection(f.facts, v, `${deps.adminUrl}/galleries/${galleryId}`),
            );
        }),
      );
      events.on('booking.advance_changed', ({ bookingId }) =>
        run(async () => {
          if (adjusted.has(bookingId)) return;
          const f = await facts(bookingId);
          if (f) await send('booking.advance_changed', [f.b.customerEmail], t.advanceChanged(f.facts));
        }),
      );
      events.on('booking.cancelled', ({ bookingId }) =>
        run(async () => {
          const f = await facts(bookingId);
          if (f)
            await send(
              'booking.cancelled',
              [f.b.customerEmail],
              t.bookingCancelled(f.facts, await repo.pendingRefund(bookingId)),
            );
        }),
      );
      events.on('booking.cancel_requested', ({ bookingId }) =>
        run(async () => {
          const f = await facts(bookingId);
          if (f)
            await send(
              'booking.cancel_requested',
              f.owner,
              t.ownerCancelRequest(f.facts, f.b.cancelReason, f.adminLink),
            );
        }),
      );
      events.on('booking.cancel_declined', ({ bookingId }) =>
        run(async () => {
          const f = await facts(bookingId);
          if (f) await send('booking.cancel_declined', [f.b.customerEmail], t.cancelDeclined(f.facts));
        }),
      );
      events.on('reschedule.declined', ({ bookingId }) =>
        run(async () => {
          const f = await facts(bookingId);
          // nothing "stays" on a booking that has since ended
          if (f && !['cancelled', 'expired'].includes(f.b.status))
            await send('reschedule.declined', [f.b.customerEmail], t.rescheduleDeclined(f.facts));
        }),
      );
      events.on('booking.rescheduled', ({ bookingId, from }) =>
        run(async () => {
          const f = await facts(bookingId);
          if (f) await send('booking.rescheduled', [f.b.customerEmail], t.rescheduled(f.facts, from));
        }),
      );
      events.on('balance.reminder', ({ bookingId, balance }) =>
        run(async () => {
          const f = await facts(bookingId);
          if (!f) return;
          const pay = f.b.paymentMethod
            ? await deps.instructions(f.b.paymentMethod, balance, f.b.code).catch(() => null)
            : null;
          await send('balance.reminder', [f.b.customerEmail], t.balanceReminder(f.facts, balance, pay));
        }),
      );
      events.on('refund.paid', ({ bookingId, refundId }) =>
        run(async () => {
          const [f, r] = await Promise.all([facts(bookingId), repo.refund(refundId)]);
          if (f && r)
            await send('refund.paid', [f.b.customerEmail], t.refundPaid(f.facts, r.amount, r.number, r.utr));
        }),
      );
      events.on('reschedule.requested', ({ bookingId, requestId }) =>
        run(async () => {
          const [f, q] = await Promise.all([facts(bookingId), repo.rescheduleRequest(requestId)]);
          if (f && q)
            await send(
              'reschedule.requested',
              f.owner,
              t.ownerRescheduleRequest(
                f.facts,
                (JSON.parse(q.days) as { date: string }[]).map((d) => d.date),
                q.note,
                f.adminLink,
              ),
            );
        }),
      );
    },

    /** Daily: one email to the owner listing payments that have waited too long. Nothing is sent when none have. Never expires anything. */
    async dailyReminder() {
      const now = clock.now();
      const cutoff = new Date(now.getTime() - deps.staleHours * 3_600_000).toISOString();
      const [rows, studio] = await Promise.all([repo.stalePayments(cutoff), repo.studio()]);
      if (rows.length === 0) return { sent: 0, waiting: 0 };
      const items = rows.map((r) => ({
        code: r.code,
        customerName: r.customerName,
        amount: r.amount,
        waitedHours: Math.floor((now.getTime() - new Date(r.createdAt).getTime()) / 3_600_000),
      }));
      await send(
        'daily.reminder',
        studio.ownerEmails,
        t.ownerWaitingReminder(items, deps.staleHours, `${deps.adminUrl}/bookings`),
      );
      return { sent: studio.ownerEmails.length, waiting: rows.length };
    },
  };
}
export type Notifications = ReturnType<typeof createNotifications>;
