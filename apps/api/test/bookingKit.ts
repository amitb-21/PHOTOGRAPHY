import { env } from 'cloudflare:test';
import { addDays, todayIST } from '@studio/booking-core';
import { expect } from 'vitest';
import { call } from './helpers';

/** Shared setup for booking tests: a shop (tier, teams, package), payment settings, and customer-side calls. */
export const j = async <T = any>(r: Response) => (await r.json()) as T;
let ipN = 0;
export const ip = (a = 71) => `${a}.${Math.floor(++ipN / 250)}.${ipN % 250}.9`;
export const rnd = () => Math.random().toString(36).slice(2, 7);
export const phoneNo = () => '98' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
export const day = (n = 30) => addDays(todayIST(), n);
export const utr = () => String(Math.floor(Math.random() * 1e11)).padStart(11, '1') + '1';

export const settings = {
  enabledMethods: ['upi', 'bank', 'cash'],
  upiId: 'placeholder@examplebank',
  upiName: 'Placeholder Studio',
  bankAccountName: 'Placeholder Studio',
  bankAccountNo: '000000000000',
  ifsc: 'DEMO0000001',
  bankName: 'Placeholder Bank',
  holdHours: { upi: 24, bank: 48, cash: 48, admin: 48 },
  refundPolicy: [
    { minDays: 60, pct: 100 },
    { minDays: 30, pct: 50 },
    { minDays: 0, pct: 0 },
  ],
  bookingPrefix: 'AS',
  receiptPrefix: 'AS',
  refundPrefix: 'RN',
  gstin: '',
  gstRateBp: 1800,
  gstInclusive: true,
};

export const adminApi = (cookie: string) => (method: string, path: string, json?: unknown) =>
  call('/api/admin' + path, { method, json, cookie });

export async function shop(cookie: string, teams = 2) {
  const api = adminApi(cookie);
  const cat = await j(await api('POST', '/categories', { name: 'Weddings ' + rnd() }));
  const tier = await j(await api('POST', '/tiers', { name: 'Tier ' + rnd() }));
  for (let i = 0; i < teams; i++) await api('POST', '/teams', { tierId: tier.id, name: `Team ${i + 1}` });
  const pkg = await j(
    await api('POST', '/packages', {
      categoryId: cat.id,
      tierId: tier.id,
      name: 'Gold',
      basePrice: 100_000_00,
      extraDayPrice: 60_000_00,
      extraHourPrice: 5_000_00,
      includedHours: 6,
      inclusions: [],
    }),
  );
  return { tier: tier.id as string, pkg: pkg.id as string };
}

export async function book(packageId: string, dates: string[], extra: Record<string, unknown> = {}) {
  const q = await j(
    await call('/api/estimate', {
      method: 'POST',
      json: { packageId, days: dates.map((date) => ({ date })), hours: 6, addons: [] },
    }),
  );
  return call('/api/bookings', {
    method: 'POST',
    ip: ip(),
    json: {
      packageId,
      days: dates.map((date) => ({ date })),
      hours: 6,
      addons: [],
      customer: { name: 'Asha Rao', phone: phoneNo(), email: 'asha@example.com' },
      method: 'upi',
      priceVersion: q.priceVersion,
      expectedTotal: q.total,
      turnstileToken: 'ok',
      ...extra,
    },
  });
}

/** A booking with a submitted UTR, ready for the owner to check. */
export async function submitted(pkg: string, date: string) {
  const b = await j(await book(pkg, [date]));
  const p = await j(
    await call(`/api/bookings/${b.code}/payments`, { method: 'POST', json: { utr: utr() }, ip: ip() }),
  );
  const row = (await env.DB.prepare('SELECT id FROM bookings WHERE code = ?')
    .bind(b.code)
    .first<{ id: string }>())!;
  return { code: b.code as string, bookingId: row.id, paymentId: p.paymentId as string };
}

export const count = async (sql: string, ...b: unknown[]) =>
  (await env.DB.prepare(sql)
    .bind(...b)
    .first<{ n: number }>())!.n;

export async function setupSettings(cookie: string) {
  expect((await adminApi(cookie)('PUT', '/payment-settings', settings)).status).toBe(200);
}
