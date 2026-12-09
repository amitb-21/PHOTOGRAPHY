import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { call, login } from '../../../test/helpers';

const good = {
  enabledMethods: ['upi', 'bank', 'cash'],
  upiId: 'placeholder@examplebank',
  upiName: 'Placeholder Studio',
  bankAccountName: 'Placeholder Studio',
  bankAccountNo: '000000000000',
  ifsc: 'demo0000001',
  bankName: 'Placeholder Bank',
  holdHours: { upi: 24, bank: 48, cash: 48, admin: 48 },
  refundPolicy: [
    { minDays: 60, pct: 100 },
    { minDays: 30, pct: 50 },
    { minDays: 0, pct: 0 },
  ],
  bookingPrefix: 'as',
  receiptPrefix: 'as',
  refundPrefix: 'rn',
  gstin: '',
  gstRateBp: 1800,
  gstInclusive: true,
};

let nextIp = 0;
async function admin() {
  const { cookie } = await login(`7.7.${Math.floor(++nextIp / 200)}.${nextIp % 200}`); // one address each: the login limit is per IP
  const put = (json: unknown) => call('/api/admin/payment-settings', { method: 'PUT', json, cookie });
  const get = async () =>
    (await call('/api/admin/payment-settings', { cookie })).json() as Promise<Record<string, any>>;
  return { cookie, put, get };
}
const msg = async (res: Response) => ((await res.json()) as { error: { message: string } }).error.message;

describe('payment settings (admin)', () => {
  it('needs a signed-in admin, for reading and for saving', async () => {
    expect((await call('/api/admin/payment-settings')).status).toBe(401);
    expect((await call('/api/admin/payment-settings', { method: 'PUT', json: good })).status).toBe(401);
  });

  it('starts with usable defaults and shows the next numbers and the document type', async () => {
    const { get } = await admin();
    const s = await get();
    expect(s.enabledMethods).toEqual(['upi', 'bank', 'cash']);
    expect(s.holdHours).toEqual({ upi: 24, bank: 48, cash: 48, admin: 48 });
    expect(s.refundPolicy).toHaveLength(3);
    expect(s.documentType).toBe('receipt');
    expect(s.nextReceiptNumber).toMatch(/^AS\/\d\d-\d\d\/0001$/);
    expect(s.nextRefundNumber).toMatch(/^RN\/\d\d-\d\d\/0001$/);
    expect(s).not.toHaveProperty('receiptFy');
  });

  it('saves everything, tidies capital letters, and a reload shows it', async () => {
    const { put, get } = await admin();
    expect((await put(good)).status).toBe(200);
    const s = await get();
    expect(s).toMatchObject({
      ifsc: 'DEMO0000001',
      bookingPrefix: 'AS',
      receiptPrefix: 'AS',
      refundPrefix: 'RN',
      upiId: 'placeholder@examplebank',
    });
  });

  it('turns documents into tax invoices when a valid GSTIN is saved, and back', async () => {
    const { put, get } = await admin();
    await put({ ...good, gstin: '21abcde1234f1z5' });
    expect(await get()).toMatchObject({ gstin: '21ABCDE1234F1Z5', documentType: 'tax_invoice' });
    await put({ ...good, gstin: '' });
    expect((await get()).documentType).toBe('receipt');
  });

  it('explains what is missing: UPI or bank details when those methods are on', async () => {
    const { put } = await admin();
    expect(await msg(await put({ ...good, upiId: '' }))).toMatch(/UPI ID, or turn UPI off/);
    expect(await msg(await put({ ...good, bankAccountNo: '' }))).toMatch(
      /account number, or turn bank transfer off/,
    );
    expect(
      (
        await put({
          ...good,
          enabledMethods: ['cash'],
          upiId: '',
          upiName: '',
          bankAccountName: '',
          bankAccountNo: '',
          ifsc: '',
          bankName: '',
        })
      ).status,
    ).toBe(200);
  });

  it('refuses a bad refund policy, a bad prefix, a bad IFSC, GSTIN, UPI ID, hours and no method at all', async () => {
    const { put } = await admin();
    const tiers = (t: unknown) => put({ ...good, refundPolicy: t });
    expect(await msg(await tiers([{ minDays: 30, pct: 50 }]))).toMatch(/0 days/);
    expect(
      await msg(
        await tiers([
          { minDays: 30, pct: 20 },
          { minDays: 0, pct: 80 },
        ]),
      ),
    ).toMatch(/bigger refund/);
    expect(await msg(await put({ ...good, receiptPrefix: 'ABCD' }))).toMatch(/Receipt prefix/);
    expect(await msg(await put({ ...good, bookingPrefix: 'A' }))).toMatch(/Booking code prefix/);
    expect(await msg(await put({ ...good, ifsc: 'NOPE' }))).toMatch(/IFSC/);
    expect(await msg(await put({ ...good, gstin: '123' }))).toMatch(/GSTIN/);
    expect(await msg(await put({ ...good, upiId: 'no-at-sign' }))).toMatch(/UPI ID looks like/);
    expect(await msg(await put({ ...good, holdHours: { ...good.holdHours, upi: 0 } }))).toMatch(
      /at least 1 hour/,
    );
    expect(await msg(await put({ ...good, enabledMethods: [] }))).toMatch(/at least one payment method/);
    expect((await put({ ...good, gstRateBp: 5000 })).status).toBe(400);
  });

  it('does not touch the price version or the advance (those belong to the rules)', async () => {
    const { put } = await admin();
    const before = await env.DB.prepare(
      'SELECT price_version AS v, advance_mode AS m, advance_value AS a FROM settings WHERE id = 1',
    ).first();
    await put({ ...good, holdHours: { upi: 12, bank: 36, cash: 36, admin: 72 } });
    expect(
      await env.DB.prepare(
        'SELECT price_version AS v, advance_mode AS m, advance_value AS a FROM settings WHERE id = 1',
      ).first(),
    ).toEqual(before);
  });

  it('blocks a request with a foreign Origin', async () => {
    const { cookie } = await admin();
    const res = await call('/api/admin/payment-settings', {
      method: 'PUT',
      json: good,
      cookie,
      origin: 'https://evil.example',
    });
    expect(res.status).toBe(403);
  });
});

describe('payment options (public, live)', () => {
  it('lists only the methods that work, with hold hours and refund tiers, and never an account number', async () => {
    const { put } = await admin();
    await put({
      ...good,
      enabledMethods: ['upi', 'cash'],
      holdHours: { upi: 12, bank: 48, cash: 36, admin: 48 },
    });
    const res = await call('/api/payment-options');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = (await res.json()) as Record<string, any>;
    expect(body.methods).toEqual(['upi', 'cash']);
    expect(body.holdHours).toEqual({ upi: 12, cash: 36 });
    expect(body.refundPolicy).toEqual(good.refundPolicy);
    const text = JSON.stringify(body);
    for (const secret of [good.upiId, good.bankAccountNo, good.ifsc.toUpperCase(), good.bankAccountName])
      expect(text).not.toContain(secret);
  });

  it('hides a method that is on but has no details yet (for example straight after the migration)', async () => {
    await env.DB.prepare(
      "UPDATE settings SET upi_id = '', upi_name = '', bank_account_no = '', enabled_methods = '[\"upi\",\"bank\",\"cash\"]' WHERE id = 1",
    ).run();
    const body = (await (await call('/api/payment-options')).json()) as { methods: string[] };
    expect(body.methods).toEqual(['cash']);
  });

  it('does not leak payment details through the public site endpoint either', async () => {
    const { put } = await admin();
    await put(good);
    const text = JSON.stringify(await (await call('/api/public/site')).json());
    for (const secret of [good.upiId, good.bankAccountNo, 'DEMO0000001']) expect(text).not.toContain(secret);
  });
});
