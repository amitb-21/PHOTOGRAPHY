/**
 * Phase 3 "done when", locally, through the screens people use:
 * request, reference sent, owner verifies, receipt downloads; an expired hold releases its date;
 * a custom-quote request becomes a held booking that the customer pays the same way.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { addDays, todayIST } from '@studio/booking-core';
import type { Page } from '@playwright/test';
import { unique, uniqueIp } from '../app';
import { button, expect, link, notice, test } from '../admin/fixtures';

const apiDir = fileURLToPath(new URL('../../../api', import.meta.url));
const phoneNumber = () => '97' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
const utr = () => String(Math.floor(Math.random() * 9e11) + 1e11);
const someDay = () => addDays(todayIST(), 270 + Math.floor(Math.random() * 150));

type Api = <T = unknown>(method: string, path: string, data?: unknown) => Promise<T>;

/** A package with exactly one team, so its date is either free or full. */
async function oneTeamPackage(api: Api, name: string) {
  const category = await api<{ id: string }>('POST', '/categories', { name });
  const tier = await api<{ id: string }>('POST', '/tiers', { name });
  await api('POST', '/teams', { tierId: tier.id, name: 'Team 1' });
  const pkg = await api<{ id: string }>('POST', '/packages', {
    categoryId: category.id,
    tierId: tier.id,
    name,
    basePrice: 100_000_00,
    extraDayPrice: 0,
    extraHourPrice: 0,
    includedHours: 6,
    inclusions: [],
  });
  return pkg.id;
}

async function sendReference(page: Page) {
  await page.getByLabel('Transaction reference (UTR)').fill(utr());
  await page.getByRole('button', { name: 'I have paid' }).click();
  await expect(page.getByRole('heading', { name: 'We are checking your payment' })).toBeVisible();
}

/** The owner finds it in the queue and says the money arrived. */
async function ownerVerifies(page: Page, code: string) {
  await page.goto('/admin/bookings');
  await page
    .getByRole('list', { name: 'Payments to check' })
    .getByRole('link', { name: new RegExp(code) })
    .click();
  await button(page, 'Mark as received').click();
  await page.getByRole('button', { name: 'Yes, it arrived' }).click();
  await expect(notice(page).first()).toContainText(/Receipt AS\/\d\d-\d\d\/\d{4} issued/);
}

async function receiptDownloads(page: Page, code: string) {
  await page.goto(`/booking/?c=${code}`);
  await expect(page.getByRole('heading', { name: 'Your booking is confirmed' })).toBeVisible();
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Download PDF: receipt AS\// }).click();
  expect(
    readFileSync(await (await saved).path())
      .subarray(0, 5)
      .toString(),
  ).toBe('%PDF-');
}

test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'CF-Connecting-IP': uniqueIp() });
});

test('request, reference sent, owner verifies, receipt downloads', async ({ page, api }) => {
  void api; // signs the owner in
  await page.goto('/book/');
  await page.getByLabel('Essential', { exact: false }).check();
  await page.getByRole('button', { name: 'Next month' }).click();
  const free = page.locator('.cal-day:not([disabled]):not(.is-on)');
  await expect(free.first()).toBeVisible();
  await free.last().click();
  await page.getByRole('button', { name: 'Book these dates' }).click();
  await page.getByLabel('Your name').fill('Done When');
  await page.getByLabel('Phone').fill(phoneNumber());
  await page.getByLabel('Email').fill('done@example.com');
  await page.getByRole('button', { name: 'Hold my dates' }).click();
  await expect(page.getByRole('heading', { name: 'Your dates are held' })).toBeVisible();
  const code = new URL(page.url()).searchParams.get('c')!;
  await sendReference(page);
  await ownerVerifies(page, code);
  await receiptDownloads(page, code);
});

test('an expired hold releases its date', async ({ page, api }, info) => {
  const packageId = await oneTeamPackage(api, unique(info, 'Expire'));
  const date = someDay();
  const book = async () => {
    const want = { packageId, days: [{ date }], hours: 6, addons: [] };
    const est = await (await page.request.post('/api/estimate', { data: want })).json();
    return page.request.post('/api/bookings', {
      headers: { 'CF-Connecting-IP': uniqueIp() },
      data: {
        ...want,
        customer: { name: 'Slow Payer', phone: phoneNumber(), email: 'slow@example.com' },
        method: 'upi',
        priceVersion: est.priceVersion,
        expectedTotal: est.total,
        turnstileToken: 'ok',
      },
    });
  };
  const first = await book();
  expect(first.status(), await first.text()).toBe(201);
  const code = ((await first.json()) as { code: string }).code;
  expect((await book()).status()).toBe(409); // the only team is held

  // time cannot be waited out here, so the hold's end is moved into the past in the local database
  expect(code).toMatch(/^AS-[0-9A-Z]+$/);
  const sql = `UPDATE bookings SET hold_expires_at = '2000-01-01T00:00:00.000Z' WHERE code = '${code}'`;
  execFileSync(
    'pnpm',
    [
      'exec',
      'wrangler',
      'd1',
      'execute',
      'studio',
      '--local',
      '--persist-to',
      '.wrangler/stack',
      '--command',
      `"${sql}"`,
    ],
    { cwd: apiDir, shell: true, stdio: 'pipe' },
  );
  await page.request.get('/cdn-cgi/local/scheduled?cron=0+*+*+*+*'); // the hourly job

  await page.goto(`/booking/?c=${code}`);
  await expect(page.getByRole('heading', { name: 'The hold on these dates ran out' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'I have paid' })).toHaveCount(0);
  const again = await book();
  expect(again.status(), await again.text()).toBe(201);
});

test('a custom-quote request becomes a held booking, paid through the same flow', async ({
  page,
  api,
}, info) => {
  const name = unique(info, 'Quote');
  await oneTeamPackage(api, name);
  const customer = `Quote ${Date.now().toString(36)}`;
  await page.goto('/book/?quote=1');
  await page.getByLabel('What is the event?').fill('Destination wedding');
  await page.getByLabel('Where is it?').fill('Puri');
  await page.getByLabel('Your name').fill(customer);
  await page.getByLabel('Phone').fill(phoneNumber());
  await page.getByLabel('Email').fill('quote@example.com');
  await page.getByRole('button', { name: 'Send my request' }).click();
  await expect(page.getByRole('heading', { name: 'Your request is with us' })).toBeVisible();

  await page.goto('/admin/quotes');
  await page
    .getByRole('listitem')
    .filter({ hasText: customer })
    .getByRole('link', { name: 'Make a booking' })
    .click();
  await page.getByLabel('Package').selectOption({ label: name });
  await page.getByLabel('Day 1').fill(someDay());
  await page.getByLabel('Agreed total (₹), if different').fill('80000');
  await button(page, 'Make the booking').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Booking made' })).toBeVisible();
  const shared = await page.getByRole('link', { name: /\/booking\/\?c=AS-/ }).textContent();
  const code = new URL(shared!.trim()).searchParams.get('c')!;
  await link(page, 'Open the booking').click();

  await page.goto(`/booking/?c=${code}`);
  await expect(page.getByRole('heading', { name: 'Your dates are held' })).toBeVisible();
  await sendReference(page);
  await ownerVerifies(page, code);
  await receiptDownloads(page, code);
});
