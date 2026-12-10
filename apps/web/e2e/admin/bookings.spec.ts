import { addDays, todayIST } from '@studio/booking-core';
import { readFile } from 'node:fs/promises';
import { phoneLayout, scan, uniqueIp, unique } from '../app';
import { collectErrors } from '../helpers';
import { button, expect, link, notice, test } from './fixtures';

type Api = <T = unknown>(method: string, path: string, data?: unknown) => Promise<T>;
type Page = import('@playwright/test').Page;

let dayN = 0;
/** A date of its own, so tests and retries never fight over the same team. */
const day = () => addDays(todayIST(), 60 + (Math.floor(Math.random() * 200) + ++dayN));

async function shop(api: Api, name: string) {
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

/** What a customer's browser does: price, book, say "I paid". Returns the code. */
async function customerBooks(
  page: Page,
  packageId: string,
  date: string,
  name = 'Meera Nair',
  email = 'meera@example.com',
) {
  const ip = { 'CF-Connecting-IP': uniqueIp() };
  const est = await (
    await page.request.post('/api/estimate', {
      data: { packageId, days: [{ date }], hours: 6, addons: [] },
    })
  ).json();
  const res = await page.request.post('/api/bookings', {
    headers: ip,
    data: {
      packageId,
      days: [{ date }],
      hours: 6,
      addons: [],
      customer: { name, phone: '98765 43210', email },
      method: 'upi',
      priceVersion: est.priceVersion,
      expectedTotal: est.total,
      turnstileToken: 'ok',
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  const { code } = await res.json();
  const utr = String(Math.floor(Math.random() * 1e11)).padStart(11, '1') + '1';
  const pay = await page.request.post(`/api/bookings/${code}/payments`, { headers: ip, data: { utr } });
  expect(pay.status(), await pay.text()).toBe(201);
  return { code: code as string, utr };
}

test.describe('bookings: the owner checks payments', () => {
  test('loads, passes the scan, no console errors', async ({ page, api, isMobile }) => {
    void api;
    const errors = collectErrors(page);
    await page.goto('/admin/bookings');
    await expect(page.getByRole('heading', { level: 1, name: 'Bookings' })).toBeVisible();
    await expect(page.getByText('Loading…')).toHaveCount(0);
    await expect(page).toHaveTitle('Bookings — Studio admin');
    await phoneLayout(page, isMobile, 'bookings');
    await scan(page, 'bookings');
    expect(errors).toEqual([]);
  });

  test('a customer pays; the owner sees it waiting, marks it received, and a numbered receipt is issued', async ({
    page,
    api,
  }, info) => {
    const pkg = await shop(api, unique(info, 'Pay'));
    const { code, utr } = await customerBooks(page, pkg, day());

    await page.goto('/admin/bookings');
    const queue = page.getByRole('list', { name: 'Payments to check' });
    const item = queue.getByRole('link', { name: new RegExp(`Meera Nair.*${code}`) });
    await expect(item).toBeVisible();
    await expect(item).toContainText(/Waiting (just now|\d+ min)/);
    await item.click();

    await expect(page.getByRole('heading', { level: 1, name: 'Meera Nair' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Payment to check' })).toBeVisible();
    await expect(page.getByText(`Reference (UTR): ${utr}`)).toBeVisible();
    await scan(page, 'booking detail');

    await button(page, 'Mark as received').click();
    await expect(page.getByRole('dialog', { name: 'Did the money arrive?' })).toBeVisible();
    await page.getByRole('button', { name: 'Yes, it arrived' }).click();

    await expect(notice(page).first()).toContainText(/Receipt AS\/\d\d-\d\d\/\d{4} issued/);
    await expect(page.getByRole('heading', { name: 'Payment to check' })).toHaveCount(0);
    // 4.3: a team can be given to the confirmed day
    const team = page.getByLabel(/^Team for /);
    await team.selectOption({ index: 1 });
    await expect(page.getByText('Team saved.')).toBeVisible();
    await expect(team).not.toHaveValue('');
    await expect(page.getByText(/Confirmed/).first()).toBeVisible();
    await expect(page.getByRole('list', { name: 'Payments' })).toContainText(/received.*receipt AS\//);
    await expect(page.getByText('Received', { exact: true })).toBeVisible();

    // the receipt is drawn into a PDF, for the owner here and for the customer on the booking page
    const saved = page.waitForEvent('download');
    await page.getByRole('button', { name: /^Download receipt AS\// }).click();
    expect((await saved).suggestedFilename()).toMatch(/^AS-\d\d-\d\d-\d{4}\.pdf$/);

    await page.goto(`/booking/?c=${code}`);
    await expect(page.getByRole('heading', { name: 'Your booking is confirmed' })).toBeVisible();
    await scan(page, 'confirmed booking page');
    const mine = page.waitForEvent('download');
    await page.getByRole('button', { name: /^Download PDF: receipt AS\// }).click();
    const file = await (await mine).path();
    expect((await import('node:fs')).readFileSync(file).subarray(0, 5).toString()).toBe('%PDF-');

    // it has left the queue
    await page.goto('/admin/bookings');
    await expect(queue.getByRole('link', { name: new RegExp(code) })).toHaveCount(0);
  });

  test('"not received" needs a reason and puts the booking back to waiting for payment', async ({
    page,
    api,
  }, info) => {
    const pkg = await shop(api, unique(info, 'Reject'));
    const { code } = await customerBooks(page, pkg, day());
    await page.goto('/admin/bookings');
    await page
      .getByRole('list', { name: 'Payments to check' })
      .getByRole('link', { name: new RegExp(code) })
      .click();
    await button(page, 'Not received').click();
    const dialog = page.getByRole('dialog', { name: 'The money did not arrive' });
    await dialog.getByLabel('What should the customer be told?').fill('The amount did not reach our account');
    await dialog.getByRole('button', { name: 'Mark as not received' }).click();
    await expect(notice(page).first()).toContainText(/not received/i);
    await expect(page.getByText('Waiting for payment').first()).toBeVisible();
    await expect(page.getByRole('list', { name: 'Payments' })).toContainText(
      'The amount did not reach our account',
    );
    const view = await (
      await page.request.get(`/api/bookings/${code}`, { headers: { 'CF-Connecting-IP': uniqueIp() } })
    ).json();
    expect(view.payments[0]).toMatchObject({ status: 'rejected' });
  });

  test('a payment waiting over 24 hours is highlighted in words, not colour alone', async ({ page, api }) => {
    void api;
    const old = new Date(Date.now() - 30 * 3_600_000).toISOString();
    await page.route('**/api/admin/payments/queue', (route) =>
      route.fulfill({
        json: {
          items: [
            {
              paymentId: 'p1',
              bookingId: 'b1',
              code: 'AS-TESTCODE',
              customerName: 'Late Customer',
              customerPhone: '9876543210',
              method: 'upi',
              kind: 'advance',
              amount: 25_000_00,
              utr: '123412341234',
              hasScreenshot: false,
              submittedAt: old,
              waitedMinutes: 30 * 60,
              stale: true,
            },
          ],
        },
      }),
    );
    await page.goto('/admin/bookings');
    const item = page.getByRole('list', { name: 'Payments to check' }).getByRole('link');
    await expect(item).toContainText('Waiting 1 day 6 hours · over 24 hours, please check');
    await scan(page, 'bookings with a stale payment');
  });
});

test.describe('receipt PDFs from the real page', () => {
  for (const [script, name, selectable] of [
    ['English', 'Meera Nair', true],
    ['Odia', 'ଆଶା ରାଓ', false],
  ] as const)
    test(`a receipt with an ${script} name ${selectable ? 'is real text' : 'is drawn as a picture'}`, async ({
      page,
      api,
    }, info) => {
      const pkg = await shop(api, unique(info, `Pdf ${script}`));
      // its own email: a repeat phone and email would keep the earlier name
      const { code } = await customerBooks(page, pkg, day(), name, `pdf-${Date.now()}@example.com`);
      const queue = await api<{ items: { paymentId: string; code: string }[] }>('GET', '/payments/queue');
      await api('POST', `/payments/${queue.items.find((i) => i.code === code)!.paymentId}/verify`);

      await page.goto(`/booking/?c=${code}`);
      const saved = page.waitForEvent('download');
      await page.getByRole('button', { name: /^Download PDF: receipt AS\// }).click();
      const download = await saved;
      const file = info.outputPath(`receipt-${script}.pdf`);
      await download.saveAs(file);
      const bytes = (await import('node:fs')).readFileSync(file);
      console.log(`[receipt] ${script}: ${bytes.length} bytes`);

      const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const doc = await getDocument({ data: new Uint8Array(bytes) }).promise;
      const { items } = await (await doc.getPage(1)).getTextContent();
      const text = items.map((i) => ('str' in i ? i.str : '')).join('');
      if (selectable) {
        expect(text).toContain('₹25,000');
        expect(text).toMatch(/AS\/\d\d-\d\d\/\d{4}/);
        expect(text).toContain(name);
      } else expect(text).toBe('');
    });
});

test.describe('bookings: cash, price, advance, and bookings made by the owner', () => {
  test('from a quote request: a booking with an agreed total and advance, the link to share, then cash and a price change', async ({
    page,
    api,
  }, info) => {
    const name = unique(info, 'Custom');
    await shop(api, name);
    const request = await page.request.post('/api/quote-requests', {
      headers: { 'CF-Connecting-IP': uniqueIp() },
      data: {
        name: 'Ravi Menon',
        phone: '98111 22233',
        email: 'ravi@example.com',
        eventType: 'Destination wedding',
        dates: [],
        location: 'Goa',
        notes: 'Three days on the beach',
        turnstileToken: 'ok',
      },
    });
    expect(request.status()).toBe(201);

    await page.goto('/admin/bookings');
    await link(page, 'Quote requests (1 new)')
      .or(page.getByRole('link', { name: /^Quote requests/ }))
      .click();
    await expect(page.getByRole('heading', { level: 1, name: 'Quote requests' })).toBeVisible();
    await scan(page, 'quote requests');
    const card = page.getByRole('listitem').filter({ hasText: 'Ravi Menon' }).first();
    await expect(card).toContainText('Destination wedding');
    await card.getByRole('link', { name: 'Make a booking' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'New booking' })).toBeVisible();
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Ravi Menon');
    await page.getByLabel('Package').selectOption({ label: name });
    await page.getByLabel('Day 1').fill(day());
    await page.getByLabel('Agreed total (₹), if different').fill('80000');
    await page.getByLabel('Advance').selectOption('percent');
    await page.getByLabel('Percent').fill('50');
    await scan(page, 'new booking');
    await button(page, 'Make the booking').click();

    await expect(page.getByRole('heading', { level: 1, name: 'Booking made' })).toBeVisible();
    await expect(page.getByText(/Total ₹80,000; advance ₹40,000/)).toBeVisible();
    const wa = page.getByRole('link', { name: 'Send on WhatsApp' });
    await expect(wa).toHaveAttribute('href', /^https:\/\/wa\.me\/919811122233\?text=/);
    await expect(page.getByRole('link', { name: /\/booking\/\?c=AS-/ })).toBeVisible();
    await link(page, 'Open the booking').click();

    // cash received for the whole advance
    await expect(page.getByRole('heading', { level: 1, name: 'Ravi Menon' })).toBeVisible();
    await button(page, 'Record cash received').click();
    const cash = page.getByRole('dialog', { name: 'Record cash received' });
    await expect(cash.getByLabel('Amount received (₹)')).toHaveValue('40000');
    await cash.getByRole('button', { name: 'Record and issue receipt' }).click();
    await expect(notice(page).first()).toContainText(/Receipt AS\/\d\d-\d\d\/\d{4} issued/);
    await expect(page.getByText('Advance paid').first()).toBeVisible();

    // a discount, with a reason, is logged
    await button(page, 'Change the price').click();
    const price = page.getByRole('dialog', { name: 'Change the price' });
    await price.getByLabel('Percent').fill('10');
    await price.getByLabel('Reason').fill('Repeat client');
    await price.getByRole('button', { name: 'Change the price' }).click();
    await expect(notice(page).first()).toContainText('Price changed');
    await expect(page.getByRole('list', { name: 'Changes' })).toContainText(
      '₹80,000 → ₹72,000 · Repeat client',
    );
    await expect(page.getByText('Total', { exact: true })).toBeVisible();

    // the advance, never below what is paid
    await button(page, 'Change the advance').click();
    const adv = page.getByRole('dialog', { name: 'Change the advance' });
    await adv.getByLabel('Ask for').selectOption('fixed');
    await adv.getByLabel('Amount (₹)').fill('1000');
    await adv.getByLabel('Reason').fill('Lower it');
    await adv.getByRole('button', { name: 'Change the advance' }).click();
    await expect(notice(page).first()).toContainText(/already been paid/);
    await page.keyboard.press('Escape');
  });

  test('a full date cannot be booked by the owner: the answer says so and nothing is held', async ({
    page,
    api,
  }, info) => {
    const name = unique(info, 'Full');
    const pkg = await shop(api, name);
    const date = day();
    await customerBooks(page, pkg, date);
    await page.goto('/admin/bookings/new');
    await page.getByLabel('Package').selectOption({ label: name });
    await page.getByLabel('Name', { exact: true }).fill('Walk In');
    await page.getByLabel('Phone').fill('9822233344');
    await page.getByLabel('Email').fill('walk@example.com');
    await page.getByLabel('Day 1').fill(date);
    await button(page, 'Make the booking').click();
    await expect(notice(page).first()).toContainText(/already full/);
    await expect(page.getByRole('heading', { level: 1, name: 'New booking' })).toBeVisible();
  });
});

test.describe('bookings: cancellation and refund', () => {
  test('a customer asks to cancel; the owner approves, the dates are freed, then marks the refund paid', async ({
    page,
    api,
  }, info) => {
    const pkg = await shop(api, unique(info, 'Cancel'));
    const { code } = await customerBooks(page, pkg, day());
    const queue = await api<{ items: { paymentId: string; code: string }[] }>('GET', '/payments/queue');
    await api('POST', `/payments/${queue.items.find((i) => i.code === code)!.paymentId}/verify`);
    const ask = await page.request.post(`/api/bookings/${code}/cancel`, {
      headers: { 'CF-Connecting-IP': uniqueIp() },
      data: { reason: 'Family emergency', phone: '98765 43210' },
    });
    expect(ask.status(), await ask.text()).toBe(200);

    await page.goto('/admin/bookings');
    const requests = page.getByRole('list', { name: 'Cancellation requests' });
    await expect(requests).toContainText('Family emergency');
    await requests.getByRole('link', { name: new RegExp(code) }).click();
    await expect(page.getByRole('heading', { name: 'The customer asked to cancel' })).toBeVisible();
    await scan(page, 'cancellation request');
    await button(page, 'Approve the cancellation').click();
    const dialog = page.getByRole('dialog', { name: 'Approve the cancellation' });
    await dialog.getByLabel('Refund amount (₹)').fill('10000');
    await dialog.getByRole('button', { name: 'Cancel the booking' }).click();
    await expect(notice(page).first()).toContainText(/Cancelled\. The dates are free again/);
    await expect(page.getByRole('list', { name: 'Refunds' })).toContainText('waiting for you to pay');

    await button(page, 'Mark as refunded').click();
    await page
      .getByRole('dialog', { name: 'Refund paid' })
      .getByRole('button', { name: 'Yes, it is paid' })
      .click();
    await expect(notice(page).first()).toContainText(/Refund note \S+ issued/);
    await expect(page.getByRole('list', { name: 'Refunds' })).toContainText(/paid, refund note/);
  });

  test('a customer asks for new dates; the owner sees it and can decline', async ({ page, api }, info) => {
    const pkg = await shop(api, unique(info, 'Move'));
    const { code } = await customerBooks(page, pkg, day());
    const queue = await api<{ items: { paymentId: string; code: string }[] }>('GET', '/payments/queue');
    await api('POST', `/payments/${queue.items.find((i) => i.code === code)!.paymentId}/verify`);
    const want = day();
    const res = await page.request.post(`/api/bookings/${code}/reschedule-requests`, {
      headers: { 'CF-Connecting-IP': uniqueIp() },
      data: { days: [{ date: want }], note: 'Venue changed', phone: '98765 43210' },
    });
    expect(res.status(), await res.text()).toBe(201);
    await page.goto('/admin/bookings');
    const list = page.getByRole('list', { name: 'Requests for new dates' });
    await expect(list).toContainText('Venue changed');
    await list.getByRole('button', { name: 'Decline' }).first().click();
    await expect(notice(page).first()).toContainText('Request declined');
  });

  test('the owner moves a booking to the dates the customer asked for', async ({ page, api }, info) => {
    const pkg = await shop(api, unique(info, 'Shift'));
    const { code } = await customerBooks(page, pkg, day());
    const queue = await api<{ items: { paymentId: string; code: string; bookingId: string }[] }>(
      'GET',
      '/payments/queue',
    );
    const mine = queue.items.find((i) => i.code === code)!;
    await api('POST', `/payments/${mine.paymentId}/verify`);
    const want = day();
    const res = await page.request.post(`/api/bookings/${code}/reschedule-requests`, {
      headers: { 'CF-Connecting-IP': uniqueIp() },
      data: { days: [{ date: want }], note: 'Venue changed', phone: '98765 43210' },
    });
    expect(res.status(), await res.text()).toBe(201);

    await page.goto(`/admin/bookings/${mine.bookingId}`);
    await button(page, 'Move to these dates').click();
    const dialog = page.getByRole('dialog', { name: 'Move to new dates' });
    await expect(dialog.getByLabel(/^New date for /)).toHaveValue(want);
    await scan(page, 'move dialog');
    await dialog.getByRole('button', { name: 'Move the booking' }).click();
    await expect(notice(page).first()).toContainText('Moved.');
    await expect(page.getByRole('list', { name: 'Changes' })).toContainText('Dates:');
    await expect(page.getByRole('list', { name: 'Requests for new dates' })).toContainText('accepted');
  });

  test('a booking that owes money can be reminded by email or WhatsApp', async ({ page, api }, info) => {
    const pkg = await shop(api, unique(info, 'Owes'));
    const { code } = await customerBooks(page, pkg, day());
    const queue = await api<{ items: { paymentId: string; code: string; bookingId: string }[] }>(
      'GET',
      '/payments/queue',
    );
    const mine = queue.items.find((i) => i.code === code)!;
    await api('POST', `/payments/${mine.paymentId}/verify`);

    await page.goto(`/admin/bookings/${mine.bookingId}`);
    await expect(page.getByRole('heading', { name: /^Balance due/ })).toBeVisible();
    const whatsapp = page.getByRole('link', { name: 'Remind on WhatsApp' });
    await expect(whatsapp).toHaveAttribute('href', /^https:\/\/wa\.me\/919876543210\?text=/);
    await button(page, 'Email a balance reminder').click();
    await expect(notice(page).first()).toContainText('Reminder on its way');

    // not before the last event day; then the day is moved to today
    await expect(button(page, 'Mark as completed')).toBeDisabled();
    await expect(page.getByText(/You can mark it completed from/)).toBeVisible();
    await api('POST', `/bookings/${mine.bookingId}/reschedule`, { days: [{ date: todayIST() }] });
    await page.reload();

    await button(page, 'Mark as completed').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Mark as completed' }).click();
    await expect(page.getByText('Completed').first()).toBeVisible();
    await expect(button(page, 'Move to new dates')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /^Balance due/ })).toBeVisible();
  });

  test('the ledger shows the money and downloads it for Excel', async ({ page, api }, info) => {
    const pkg = await shop(api, unique(info, 'Ledger'));
    const { code, utr } = await customerBooks(page, pkg, day());
    const queue = await api<{ items: { paymentId: string; code: string }[] }>('GET', '/payments/queue');
    await api('POST', `/payments/${queue.items.find((i) => i.code === code)!.paymentId}/verify`);

    await page.goto('/admin/ledger');
    await expect(page.getByRole('list', { name: 'Payments' })).toContainText(code);
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      button(page, 'Download for Excel (CSV)').click(),
    ]);
    expect(file.suggestedFilename()).toMatch(/^payments-.*\.csv$/);
    const text = (await readFile(await file.path())).toString('utf8');
    expect(text.startsWith('\ufeffDate,Mode,')).toBe(true);
    expect(text).toContain(code);
    expect(text).toContain(`\t${utr}`);

    await page.goto('/admin/bookings');
    await page.getByLabel('Payment', { exact: true }).selectOption('advance_paid');
    await page.getByLabel('Search by code, name or phone').fill(code);
    await expect(page.getByRole('list', { name: 'Bookings' })).toContainText('Advance paid');
  });
});
