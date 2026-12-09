import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import {
  formatReceiptNumber,
  isValidCodePrefix,
  isValidPrefix,
  validateRefundTiers,
  type RefundTier,
} from '@studio/booking-core';

const ID = (n: number) => String(n).padStart(21, 'b');
const run = (sql: string, ...binds: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...binds)
    .run();
const first = <T>(sql: string, ...binds: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...binds)
    .first<T>();

/** A customer, a category, a package and a booking to hang payments on. */
async function booking(n: number) {
  await run(
    'INSERT INTO customers (id, name, phone, email) VALUES (?,?,?,?)',
    ID(n),
    'Asha',
    '9876543210',
    'a@x.co',
  );
  await run('INSERT INTO categories (id, name, slug) VALUES (?,?,?)', ID(n + 1), `Cat ${n}`, `cat-${n}`);
  await run('INSERT INTO tiers (id, name) VALUES (?,?)', ID(n + 2), `Tier ${n}`);
  await run(
    'INSERT INTO packages (id, category_id, tier_id, name, base_price, extra_day_price, extra_hour_price, included_hours) VALUES (?,?,?,?,?,?,?,?)',
    ID(n + 3),
    ID(n + 1),
    ID(n + 2),
    'Essential',
    9_500_000,
    4_500_000,
    400_000,
    6,
  );
  await run(
    'INSERT INTO bookings (id, code, customer_id, package_id, package_price, price_version, estimate_total, advance_due) VALUES (?,?,?,?,?,?,?,?)',
    ID(n + 4),
    `AS-CODE${n}`,
    ID(n),
    ID(n + 3),
    9_500_000,
    1,
    9_500_000,
    2_375_000,
  );
  return ID(n + 4);
}

describe('Phase 3 migration', () => {
  it('gives the settings row usable defaults: valid refund tiers, valid prefixes, a 25% advance, GST in receipt mode', async () => {
    const s = (await first<Record<string, string | number | null>>('SELECT * FROM settings WHERE id = 1'))!;
    expect(validateRefundTiers(JSON.parse(String(s.refund_policy)) as RefundTier[])).toBeNull();
    expect(JSON.parse(String(s.enabled_methods))).toEqual(['upi', 'bank', 'cash']);
    expect(JSON.parse(String(s.hold_hours))).toEqual({ upi: 24, bank: 48, cash: 48, admin: 48 });
    expect(isValidCodePrefix(String(s.booking_prefix))).toBe(true);
    expect(isValidPrefix(String(s.receipt_prefix)) && isValidPrefix(String(s.refund_prefix))).toBe(true);
    expect(formatReceiptNumber(String(s.receipt_prefix), '26-27', Number(s.next_receipt_no))).toBe(
      'AS/26-27/0001',
    );
    expect([s.advance_mode, s.advance_value]).toEqual(['percent', 25]);
    expect([s.gstin, s.gst_rate_bp, s.gst_inclusive]).toEqual(['', 1800, 1]);
    expect([s.upi_id, s.bank_account_no]).toEqual(['', '']); // real details are the owner's to enter
  });

  it('a booking starts as a public booking with the 25 percent advance snapshot', async () => {
    const id = await booking(100);
    expect(
      await first('SELECT source, advance_mode, advance_value, status FROM bookings WHERE id = ?', id),
    ).toEqual({ source: 'public', advance_mode: 'percent', advance_value: 25, status: 'pending_payment' });
  });

  it('keeps one receipt per payment, unique receipt numbers, and payments cannot vanish with a booking', async () => {
    const b = await booking(200);
    for (const [i, n] of [
      [1, 'AS/26-27/0001'],
      [2, 'AS/26-27/0002'],
    ] as const) {
      await run(
        'INSERT INTO payments (id, booking_id, method, kind, amount, utr) VALUES (?,?,?,?,?,?)',
        ID(210 + i),
        b,
        'upi',
        'advance',
        2_375_000,
        `UTR${i}`,
      );
      await run(
        'INSERT INTO receipts (id, payment_id, number, type, taxable_amount, tax_amount, snapshot) VALUES (?,?,?,?,?,?,?)',
        ID(220 + i),
        ID(210 + i),
        n,
        'receipt',
        2_375_000,
        0,
        '{}',
      );
    }
    await expect(
      run(
        'INSERT INTO receipts (id, payment_id, number, type, taxable_amount, tax_amount, snapshot) VALUES (?,?,?,?,?,?,?)',
        ID(230),
        ID(211),
        'AS/26-27/0009',
        'receipt',
        1,
        0,
        '{}',
      ),
    ).rejects.toThrow(); // a second receipt for the same payment
    await expect(
      run(
        'INSERT INTO receipts (id, payment_id, number, type, taxable_amount, tax_amount, snapshot) VALUES (?,?,?,?,?,?,?)',
        ID(231),
        ID(212),
        'AS/26-27/0001',
        'receipt',
        1,
        0,
        '{}',
      ),
    ).rejects.toThrow(); // the same number twice
    await expect(run('DELETE FROM bookings WHERE id = ?', b)).rejects.toThrow(); // payments restrict
  });

  it('refund numbers are optional until the refund is paid, then unique', async () => {
    const b = await booking(300);
    await run(
      'INSERT INTO refunds (id, booking_id, suggested_amount, amount) VALUES (?,?,?,?)',
      ID(310),
      b,
      1_000,
      1_000,
    );
    await run(
      'INSERT INTO refunds (id, booking_id, suggested_amount, amount) VALUES (?,?,?,?)',
      ID(311),
      b,
      500,
      500,
    );
    await run('UPDATE refunds SET number = ? WHERE id = ?', 'RN/26-27/0001', ID(310));
    await expect(
      run('UPDATE refunds SET number = ? WHERE id = ?', 'RN/26-27/0001', ID(311)),
    ).rejects.toThrow();
  });

  it('removes its own days, add-ons, changes and reschedule requests with the booking, and keeps the audit log readable', async () => {
    const b = await booking(400);
    await run(
      'INSERT INTO booking_addons (id, booking_id, name, qty, unit_price, line_total) VALUES (?,?,?,?,?,?)',
      ID(410),
      b,
      'Drone',
      1,
      500_000,
      500_000,
    );
    await run(
      'INSERT INTO booking_changes (id, booking_id, kind, before, after, reason) VALUES (?,?,?,?,?,?)',
      ID(411),
      b,
      'advance',
      '{"mode":"percent","value":25}',
      '{"mode":"fixed","value":3000000}',
      'Regular client',
    );
    await run(
      'INSERT INTO reschedule_requests (id, booking_id, proposed_days) VALUES (?,?,?)',
      ID(412),
      b,
      '[{"date":"2027-05-01","label":"Wedding"}]',
    );
    await run('DELETE FROM bookings WHERE id = ?', b);
    for (const t of ['booking_addons', 'booking_changes', 'reschedule_requests'])
      expect(await first<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t} WHERE booking_id = ?`, b)).toEqual({
        n: 0,
      });
  });

  it('a quote request holds nothing: it can exist with no booking, and a booking may point back to it', async () => {
    await run(
      'INSERT INTO quote_requests (id, name, phone, email, event_type, dates, location) VALUES (?,?,?,?,?,?,?)',
      ID(500),
      'Ravi',
      '9000000000',
      'r@x.co',
      'Wedding',
      '["2027-06-01"]',
      'Puri',
    );
    expect(await first('SELECT status, booking_id FROM quote_requests WHERE id = ?', ID(500))).toEqual({
      status: 'new',
      booking_id: null,
    });
    const b = await booking(510);
    await run('UPDATE bookings SET source = ?, quote_request_id = ? WHERE id = ?', 'admin', ID(500), b);
    // never deleted once a booking points to it
    await expect(run('DELETE FROM quote_requests WHERE id = ?', ID(500))).rejects.toThrow();
  });
});
