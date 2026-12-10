import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { runScheduled, DAILY_CRON } from '../../cron';
import { outbox, type Mail } from '../../lib/email';
import {
  adminApi,
  book,
  day,
  ip,
  j,
  phoneNo,
  setupSettings,
  shop,
  submitted,
  utr,
} from '../../../test/bookingKit';
import { call, login } from '../../../test/helpers';

let cookie = '';
let api: ReturnType<typeof adminApi>;
beforeAll(async () => {
  cookie = (await login('74.250.0.1')).cookie;
  api = adminApi(cookie);
  await setupSettings(cookie);
});
let dayN = 0;
const near = () => day(40 + ++dayN);
const rowOf = <T = any>(sql: string, ...b: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...b)
    .first<T>();
/** What was sent while `fn` ran. */
async function sentDuring(fn: () => unknown): Promise<Mail[]> {
  const from = outbox.length;
  await fn();
  return outbox.slice(from);
}
const toCustomer = (m: Mail[]) => m.filter((x) => x.to === 'asha@example.com');
const toOwner = (m: Mail[]) => m.filter((x) => x.to !== 'asha@example.com');
const phoneOf = async (code: string) =>
  (await rowOf<{ phone: string }>(
    'SELECT c.phone FROM bookings b JOIN customers c ON c.id = b.customer_id WHERE b.code = ?',
    code,
  ))!.phone;

describe('emails for what happens to a booking', () => {
  it('a new booking: the customer gets the link and the hold, the owner is told; no phone number in either', async () => {
    const { pkg } = await shop(cookie);
    let code = '';
    const mails = await sentDuring(async () => {
      const b = await j(await book(pkg, [near()]));
      code = b.code;
    });
    const c = toCustomer(mails);
    expect(c).toHaveLength(1);
    expect(c[0]!.subject).toContain(code);
    expect(c[0]!.text).toMatch(/Held until: /);
    expect(c[0]!.text).toContain(`/booking/?c=${code}`);
    expect(c[0]!.text).toMatch(/Advance to confirm: ₹/);
    // how to pay is in the mail itself, for the method chosen
    expect(c[0]!.text).toMatch(/Pay by UPI\nUPI ID: \S+@\S+\nAmount: ₹[\d.]+\nNote: AS-/);
    const o = toOwner(mails);
    expect(o).toHaveLength(1);
    expect(o[0]!.subject).toMatch(/^New booking: Asha Rao/);
    expect(o[0]!.text).toContain('/admin/bookings/');
    for (const m of mails) expect(m.text).not.toContain((await phoneOf(code)).slice(-8));
  });

  it('payment said, then received: the owner is asked to check; the customer is told it is confirmed, with the receipt number', async () => {
    const { pkg } = await shop(cookie);
    const b = await j(await book(pkg, [near()]));
    let s!: { paymentId: string };
    const asked = await sentDuring(async () => {
      const p = await j(
        await call(`/api/bookings/${b.code}/payments`, { method: 'POST', json: { utr: utr() }, ip: ip() }),
      );
      s = p;
    });
    expect(toOwner(asked).map((m) => m.subject)).toEqual([
      expect.stringMatching(/^Payment to check: Asha Rao, ₹/),
    ]);
    expect(toCustomer(asked)).toHaveLength(0);
    const done = await sentDuring(() => api('POST', `/payments/${s.paymentId}/verify`));
    const c = toCustomer(done);
    expect(c).toHaveLength(1);
    expect(c[0]!.subject).toMatch(/confirmed/);
    expect(c[0]!.text).toMatch(/Receipt number: AS\/\d\d-\d\d\/\d{4}/);
  });

  it("a payment not found: the customer gets the owner's reason", async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, near());
    const m = toCustomer(
      await sentDuring(() =>
        api('POST', `/payments/${s.paymentId}/reject`, { reason: 'The amount did not reach us' }),
      ),
    );
    expect(m).toHaveLength(1);
    expect(m[0]!.text).toContain('The amount did not reach us');
  });

  it('a later (balance) payment gets its own receipt mail, once', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, near());
    await api('POST', `/payments/${s.paymentId}/verify`);
    const m = toCustomer(
      await sentDuring(() =>
        api('POST', `/bookings/${s.bookingId}/cash`, { amount: 75_000_00, paidOn: day(0), note: '' }),
      ),
    );
    expect(m).toHaveLength(1);
    expect(m[0]!.subject).toMatch(/We received your payment of ₹75,000/);
  });

  it('a price change sends one mail that also says the new advance; an advance change alone sends its own', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, near());
    const a = toCustomer(
      await sentDuring(() =>
        api('POST', `/bookings/${s.bookingId}/adjustments`, {
          adjustment: { kind: 'discount_percent', value: 20 },
          reason: 'Loyal client',
        }),
      ),
    );
    expect(a).toHaveLength(1);
    expect(a[0]!.text).toMatch(/now ₹80,000.*advance is now ₹20,000/);
    const b = toCustomer(
      await sentDuring(() =>
        api('PUT', `/bookings/${s.bookingId}/advance`, {
          mode: 'fixed',
          value: 30_000_00,
          reason: 'More upfront',
        }),
      ),
    );
    expect(b).toHaveLength(1);
    expect(b[0]!.subject).toMatch(/advance amount has changed/);
    expect(b[0]!.text).toContain('₹30,000');
  });

  it('cancellation: unpaid is told at once; a request tells the owner; decline and refund tell the customer', async () => {
    const { pkg } = await shop(cookie, 3);
    // unpaid
    const u = await j(await book(pkg, [near()]));
    const un = await sentDuring(async () =>
      call(`/api/bookings/${u.code}/cancel`, {
        method: 'POST',
        ip: ip(),
        json: { reason: 'Changed plans', phone: await phoneOf(u.code) },
      }),
    );
    expect(toCustomer(un)[0]!.subject).toMatch(/is cancelled/);
    // paid: request
    const s = await submitted(pkg, near());
    await api('POST', `/payments/${s.paymentId}/verify`);
    const phone = await phoneOf(s.code);
    const asked = await sentDuring(() =>
      call(`/api/bookings/${s.code}/cancel`, {
        method: 'POST',
        ip: ip(),
        json: { reason: 'Family emergency', phone },
      }),
    );
    expect(toOwner(asked)[0]!.text).toContain('Family emergency');
    expect(toCustomer(asked)).toHaveLength(0);
    const declined = toCustomer(
      await sentDuring(() => api('POST', `/bookings/${s.bookingId}/cancel/decline`, {})),
    );
    expect(declined[0]!.subject).toMatch(/stays as it was/);
    await call(`/api/bookings/${s.code}/cancel`, {
      method: 'POST',
      ip: ip(),
      json: { reason: 'Again', phone },
    });
    const approved = toCustomer(
      await sentDuring(() => api('POST', `/bookings/${s.bookingId}/cancel`, { refundAmount: 10_000_00 })),
    );
    expect(approved[0]!.text).toMatch(/refund of ₹10,000 will be sent/);
    const r = (await j(await api('GET', '/refunds?status=pending'))).items.find(
      (x: any) => x.code === s.code,
    );
    const paid = toCustomer(
      await sentDuring(() =>
        api('POST', `/refunds/${r.id}/paid`, { method: 'upi', utr: 'UTR12345', paidOn: day(0) }),
      ),
    );
    expect(paid[0]!.subject).toMatch(/refund of ₹10,000 has been sent/);
    expect(paid[0]!.text).toMatch(/Refund note: RN\/\d\d-\d\d\/\d{4}/);
    expect(paid[0]!.text).toContain('Reference: UTR12345');
  });

  it('the held mail carries the bank details when the customer chose a bank transfer', async () => {
    const { pkg } = await shop(cookie);
    const m = toCustomer(await sentDuring(() => book(pkg, [near()], { method: 'bank' })));
    expect(m[0]!.text).toMatch(/Pay by bank transfer\n[\s\S]*Account number: \d+\nIFSC: /);
  });

  it('new dates declined: the customer is told the booking stays', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, near());
    await api('POST', `/payments/${s.paymentId}/verify`);
    await call(`/api/bookings/${s.code}/reschedule-requests`, {
      method: 'POST',
      ip: ip(),
      json: { days: [{ date: day(160 + ++dayN) }], note: '', phone: await phoneOf(s.code) },
    });
    const id = (await rowOf<{ id: string }>(
      'SELECT id FROM reschedule_requests WHERE booking_id = ?',
      s.bookingId,
    ))!.id;
    const m = toCustomer(await sentDuring(() => api('POST', `/reschedule-requests/${id}/decline`)));
    expect(m).toHaveLength(1);
    expect(m[0]!.subject).toBe(`Your dates stay as they were (${s.code})`);
    // answering twice sends nothing more
    expect(await sentDuring(() => api('POST', `/reschedule-requests/${id}/decline`))).toHaveLength(0);
  });

  it('a quote request and a request for new dates tell the owner', async () => {
    const { pkg } = await shop(cookie);
    const q = toOwner(
      await sentDuring(() =>
        call('/api/quote-requests', {
          method: 'POST',
          ip: ip(),
          json: {
            name: 'Ravi Menon',
            phone: phoneNo(),
            email: 'ravi@example.com',
            eventType: 'Destination wedding',
            dates: [],
            location: 'Goa',
            notes: '',
            turnstileToken: 'ok',
          },
        }),
      ),
    );
    expect(q[0]!.subject).toMatch(/New quote request: Ravi Menon/);
    const s = await submitted(pkg, near());
    await api('POST', `/payments/${s.paymentId}/verify`);
    const want = day(120 + ++dayN);
    const m = toOwner(
      await sentDuring(async () =>
        call(`/api/bookings/${s.code}/reschedule-requests`, {
          method: 'POST',
          ip: ip(),
          json: { days: [{ date: want }], note: 'Venue changed', phone: await phoneOf(s.code) },
        }),
      ),
    );
    expect(m[0]!.text).toContain('Venue changed');
  });

  it('a mail that fails never fails the request', async () => {
    const { pkg } = await shop(cookie);
    const broken = { EMAIL_MODE: 'resend', RESEND_API_KEY: undefined };
    const q = await j(
      await call('/api/estimate', {
        method: 'POST',
        json: { packageId: pkg, days: [{ date: near() }], hours: 6, addons: [] },
      }),
    );
    const res = await call('/api/bookings', {
      method: 'POST',
      ip: ip(),
      env: broken,
      json: {
        packageId: pkg,
        days: [{ date: near() }],
        hours: 6,
        addons: [],
        customer: { name: 'Asha Rao', phone: phoneNo(), email: 'asha@example.com' },
        method: 'upi',
        priceVersion: q.priceVersion,
        expectedTotal: q.total,
        turnstileToken: 'ok',
      },
    });
    expect(res.status).toBe(201);
  });

  it('nor does it fail the owner marking a payment received, the advance or the balance', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, near());
    const failed = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = { EMAIL_MODE: 'resend', RESEND_API_KEY: undefined };
    const owner = (path: string, json?: unknown) =>
      call(`/api/admin${path}`, { method: 'POST', cookie, env: broken, json });
    try {
      expect((await owner(`/payments/${s.paymentId}/verify`)).status).toBe(200);
      const cash = await owner(`/bookings/${s.bookingId}/cash`, {
        amount: 75_000_00,
        paidOn: day(0),
        note: '',
      });
      expect(cash.ok).toBe(true);
      // both mails were really tried, and failed
      const said = failed.mock.calls.map((c) => String(c[0]));
      expect(said).toContain('mail "booking.confirmed" failed:');
      expect(said).toContain('mail "payment.verified" failed:');
    } finally {
      failed.mockRestore();
    }
    const paid = await rowOf<{ n: number }>(
      "SELECT COUNT(*) AS n FROM payments WHERE booking_id = ? AND status = 'verified'",
      s.bookingId,
    );
    expect(paid!.n).toBe(2);
  });
});

describe('the daily reminder for payments waiting too long', () => {
  const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  const clearStale = () =>
    env.DB.prepare("UPDATE payments SET created_at = ? WHERE status = 'submitted' AND created_at < ?")
      .bind(new Date().toISOString(), ago(24))
      .run();

  it('lists only payments waiting over 24 hours, once, and expires nothing', async () => {
    await clearStale();
    const { pkg } = await shop(cookie, 3);
    const old = await submitted(pkg, near());
    const fresh = await submitted(pkg, near());
    await env.DB.prepare('UPDATE payments SET created_at = ? WHERE id = ?')
      .bind(ago(30), old.paymentId)
      .run();
    const mails = await sentDuring(() => runScheduled(DAILY_CRON, env));
    expect(mails).toHaveLength(1);
    expect(mails[0]!.subject).toBe('1 payment waiting more than 24 hours');
    expect(mails[0]!.text).toContain(old.code);
    expect(mails[0]!.text).toMatch(/waiting 30 hours/);
    expect(mails[0]!.text).not.toContain(fresh.code);
    expect(await rowOf('SELECT status FROM bookings WHERE id = ?', old.bookingId)).toEqual({
      status: 'payment_submitted',
    }); // never auto-expired
    expect(await rowOf('SELECT state FROM booking_days WHERE booking_id = ?', old.bookingId)).toEqual({
      state: 'held',
    });
  });

  it('sends nothing when nothing is waiting', async () => {
    await clearStale();
    expect(await sentDuring(() => runScheduled(DAILY_CRON, env))).toHaveLength(0);
  });
});
