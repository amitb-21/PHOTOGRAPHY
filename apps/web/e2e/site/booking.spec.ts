import { expect, test, type Page } from '@playwright/test';
import { scan, uniqueIp } from '../app';
import { collectErrors } from '../helpers';

const phoneNumber = () => '98' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');

/** Each test is its own visitor, so the per-address limits of one never touch another. */
test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'CF-Connecting-IP': uniqueIp() });
});

/** Chooses a package and one free day, a different one each time so parallel tests do not fill the same date. */
async function choose(page: Page) {
  await page.goto('/book/');
  await page.getByLabel('Essential', { exact: false }).check();
  await page.getByRole('button', { name: 'Next month' }).click();
  const free = page.locator('.cal-day:not([disabled]):not(.is-on)');
  await expect(free.first()).toBeVisible();
  await free.nth(Math.floor(Math.random() * (await free.count()))).click();
  await page.getByRole('button', { name: 'Book these dates' }).click();
  await expect(page.getByRole('heading', { name: 'Your details' })).toBeVisible();
}

async function details(page: Page, phone = phoneNumber()) {
  await page.getByLabel('Your name').fill('Asha Rao');
  await page.getByLabel('Phone').fill(phone);
  await page.getByLabel('Email').fill('asha@example.com');
  return phone;
}

async function hold(page: Page) {
  await page.getByRole('button', { name: 'Hold my dates' }).click();
  await expect(page).toHaveURL(/\/booking\/\?c=AS-/);
  await expect(page.getByRole('heading', { name: 'Your dates are held' })).toBeVisible();
}

test.describe('booking online', () => {
  test('choose, give details, hold the dates, pay by UPI and send the reference', async ({ page }) => {
    const errors = collectErrors(page);
    await choose(page);
    await page.getByRole('button', { name: 'Hold my dates' }).click(); // nothing filled in
    await expect(page.getByText('Please fill this in').first()).toBeVisible();
    await details(page);
    await expect(page.getByRole('radio', { name: /UPI/ })).toBeChecked();
    await expect(page.getByText('If you cancel')).toBeVisible();
    await hold(page);

    await expect(page.getByRole('img', { name: /UPI QR code/ }).locator('svg')).toBeVisible();
    await expect(page.getByText(/held until/)).toBeVisible();
    await scan(page, 'booking page, waiting for payment');
    await page.getByRole('button', { name: 'I have paid' }).click();
    await expect(page.getByText('Type the reference number')).toBeVisible();
    await page.getByLabel('Transaction reference (UTR)').fill(String(Date.now()).slice(-12));
    await page.getByRole('button', { name: 'I have paid' }).click();

    await expect(page.getByRole('heading', { name: 'We are checking your payment' })).toBeVisible();
    await expect(page.getByText(/You can ask to cancel once it has been checked/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Request cancellation' })).toHaveCount(0);
    // The test browser reports this for every page change on the site, not only here: the fade is skipped.
    expect(errors.filter((e) => !e.includes('ViewTransition opt-in disabled'))).toEqual([]);
  });

  test('the details step passes the accessibility checks', async ({ page }) => {
    await choose(page);
    await details(page);
    await expect(page.getByRole('radio', { name: /UPI/ })).toBeChecked();
    await scan(page, 'booking details');
  });

  test('cancelling needs the phone used at booking', async ({ page }) => {
    await choose(page);
    const phone = await details(page);
    await hold(page);
    await page.getByRole('button', { name: 'Request cancellation' }).click();
    await page.getByLabel('Why are you cancelling?').fill('Plans changed');
    await page.getByLabel('Phone number used for the booking').fill('9000000000');
    await page.getByRole('button', { name: 'Cancel my booking' }).click();
    await expect(page.getByText(/could not verify this request/)).toBeVisible();
    await page.getByLabel('Phone number used for the booking').fill(phone);
    await page.getByRole('button', { name: 'Cancel my booking' }).click();
    await expect(page.getByRole('heading', { name: 'This booking is cancelled' })).toBeVisible();
  });

  test('a price that changed is shown, and booked only after the customer agrees', async ({ page }) => {
    await choose(page);
    await details(page);
    let first = true;
    await page.route('**/api/bookings', async (route) => {
      if (!first) return route.continue();
      first = false;
      const sent = route.request().postDataJSON() as { expectedTotal: number; priceVersion: number };
      await route.fulfill({
        status: 409,
        json: {
          error: {
            code: 'BOOKINGS_PRICE_CHANGED',
            message: 'The price changed while you were booking.',
            total: sent.expectedTotal + 100000,
            advanceDue: 2500000,
            priceVersion: sent.priceVersion,
          },
        },
      });
    });
    await page.getByRole('button', { name: 'Hold my dates' }).click();
    await expect(page.getByText(/Price updated from ₹.* to ₹/)).toBeVisible();
    await expect(page).toHaveURL(/\/book\//);
    await expect(page.getByRole('button', { name: 'Confirm the new price' })).toBeVisible();
  });

  test('a date taken meanwhile says so and goes back to the calendar', async ({ page }) => {
    await choose(page);
    await details(page);
    await page.route('**/api/bookings', (route) =>
      route.fulfill({
        status: 409,
        json: { error: { code: 'BOOKINGS_SLOT_TAKEN', message: 'That date was just taken.' } },
      }),
    );
    await page.getByRole('button', { name: 'Hold my dates' }).click();
    await expect(page.getByText('That date was just taken.')).toBeVisible();
    await page.getByRole('button', { name: 'Choose other dates' }).click();
    await expect(page.getByRole('heading', { name: 'Which days?' })).toBeVisible();
  });

  test('a custom quote request holds nothing and says what happens next', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/book/');
    await page.getByRole('button', { name: 'Request a custom quote' }).click();
    await page.getByRole('button', { name: 'Send my request' }).click();
    await expect(page.getByText('Please fill this in').first()).toBeVisible();
    await page.getByLabel('What is the event?').fill('Destination wedding');
    await page.getByLabel('Where is it?').fill('Goa');
    await page.getByLabel('Your name').fill('Ravi Menon');
    await page.getByLabel('Phone').fill(phoneNumber());
    await page.getByLabel('Email').fill('ravi@example.com');
    await scan(page, 'quote request');
    await page.getByRole('button', { name: 'Send my request' }).click();
    await expect(page.getByRole('heading', { name: 'Your request is with us' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('an unknown code says so and lets the customer try another', async ({ page }) => {
    await page.goto('/booking/?c=AS-ZZZZ2345');
    await expect(page.getByText('We could not find a booking with that code.')).toBeVisible();
    await expect(page.getByLabel('Booking code')).toBeVisible();
    await page.goto('/booking/');
    await expect(page.getByRole('button', { name: 'Find my booking' })).toBeVisible();
  });
});
