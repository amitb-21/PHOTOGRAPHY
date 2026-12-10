/**
 * Phase 4 "done when": the owner can run a month entirely from the dashboard. A customer books; everything after
 * that is done from the admin screens: check the money, see it on the calendar, move it, ask for the balance, take
 * it, read the ledger, finish the job, and see the month's figures agree.
 */
import { readFileSync } from 'node:fs';
import { addDays, formatDay, todayIST } from '@studio/booking-core';
import type { Page } from '@playwright/test';
import { unique, uniqueIp } from '../app';
import { button, expect, link, notice, test } from '../admin/fixtures';

const phoneNumber = () => '96' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
const utr = () => String(Math.floor(Math.random() * 9e11) + 1e11);
const monthLabel = (day: string) =>
  new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`),
  );

/** Presses "Next month" until the month of `day` is showing. */
async function goToMonth(page: Page, day: string) {
  const heading = page.locator('.a-monthbar h2');
  for (let i = 0; i < 24 && (await heading.textContent()) !== monthLabel(day); i++)
    await button(page, 'Next month').click();
  await expect(heading).toHaveText(monthLabel(day));
}

test('a month run from the dashboard', async ({ page, api }, info) => {
  test.setTimeout(120_000);
  const name = unique(info, 'Month');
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
  const first = addDays(todayIST(), 45);
  const second = addDays(todayIST(), 46);

  // the customer books and says they paid
  const headers = { 'CF-Connecting-IP': uniqueIp() };
  const wanted = { packageId: pkg.id, days: [{ date: first }], hours: 6, addons: [] };
  const quote = await (await page.request.post('/api/estimate', { data: wanted })).json();
  const made = await page.request.post('/api/bookings', {
    headers,
    data: {
      ...wanted,
      customer: { name, phone: phoneNumber(), email: 'month@example.com' },
      method: 'upi',
      priceVersion: quote.priceVersion,
      expectedTotal: quote.total,
      turnstileToken: 'ok',
    },
  });
  expect(made.status(), await made.text()).toBe(201);
  const { code } = await made.json();
  const reference = utr();
  const paid = await page.request.post(`/api/bookings/${code}/payments`, {
    headers,
    data: { utr: reference },
  });
  expect(paid.status(), await paid.text()).toBe(201);

  // Home says money is waiting; the owner checks it
  await page.goto('/admin/');
  await page.getByRole('link', { name: /payments? to check/ }).click();
  await page
    .getByRole('list', { name: 'Payments to check' })
    .getByRole('link', { name: new RegExp(code) })
    .click();
  await button(page, 'Mark as received').click();
  await page.getByRole('button', { name: 'Yes, it arrived' }).click();
  await expect(notice(page).first()).toContainText('issued');
  await expect(page.getByLabel(`Team for ${formatDay(first)}`)).not.toHaveValue(''); // the only team
  const bookingUrl = page.url();

  // it is on the calendar, with its team
  await link(page, 'Calendar').click();
  await goToMonth(page, first);
  await expect(page.getByRole('list', { name: 'Dates' })).toContainText(`Team 1 · ${name}`);

  // the family asks for the next day
  await page.goto(bookingUrl);
  await button(page, 'Move to new dates').click();
  await page.getByLabel(`New date for ${formatDay(first)}`).fill(second);
  await button(page, 'Move the booking').click();
  await expect(notice(page).first()).toContainText('Moved.');
  await expect(page.getByLabel(`Team for ${formatDay(second)}`)).not.toHaveValue('');

  // ask for the balance, then take it in cash
  await button(page, 'Email a balance reminder').click();
  await expect(notice(page).filter({ hasText: 'Reminder on its way' })).toBeVisible();
  await button(page, 'Record cash received').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Record/ })
    .click();
  await expect(notice(page).filter({ hasText: 'Cash recorded' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Balance due/ })).toHaveCount(0);

  // the day arrives (moved to today, as the test cannot wait 46 days) and the job is done
  await expect(button(page, 'Mark as completed')).toBeDisabled();
  await button(page, 'Move to new dates').click();
  await page.getByLabel(`New date for ${formatDay(second)}`).fill(todayIST());
  await button(page, 'Move the booking').click();
  await expect(page.getByLabel(`Team for ${formatDay(todayIST())}`)).toBeVisible();
  await button(page, 'Mark as completed').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Mark as completed' }).click();
  await expect(notice(page).filter({ hasText: 'Marked as completed' })).toBeVisible();

  // both payments are in the ledger, and in the file for the accountant
  await link(page, 'Bookings').click();
  await link(page, 'Payments ledger').click();
  await expect(
    page.getByRole('list', { name: 'Payments' }).getByRole('link', { name: new RegExp(code) }),
  ).toHaveCount(2);
  const saved = page.waitForEvent('download');
  await button(page, 'Download for Excel (CSV)').click();
  const csv = readFileSync(await (await saved).path(), 'utf8');
  expect(csv).toContain(reference);
  expect(csv.split('\r\n').filter((line) => line.includes(code))).toHaveLength(2);

  // and Home agrees: the whole value is this team's, with nothing left to collect
  await link(page, 'Home').click();
  await goToMonth(page, todayIST()); // the event now falls in this month
  await expect(
    page.getByRole('list', { name: 'Teams' }).getByRole('listitem').filter({ hasText: name }),
  ).toContainText('value ₹1,00,000 · balance ₹0');
});
