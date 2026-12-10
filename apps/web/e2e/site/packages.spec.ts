import { expect, test, type Page } from '@playwright/test';
import { scan } from '../app';
import { collectErrors } from '../helpers';

/** The seeded placeholder catalog (scripts/seed.mjs): Weddings has Essential (Standard tier), Signature and Heirloom (Premium). */

test.describe('packages page', () => {
  test('lists the packages with their prices, and replaces them with the live ones', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/packages/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const essential = page.locator('ol[data-draw] > li', { hasText: 'Essential' });
    // the rows are drawn as they come into view
    await essential.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, 200)); // mobile WebKit has no mouse wheel
    await expect(essential.getByRole('heading', { name: 'Essential' })).toBeVisible();
    await expect(essential).toContainText('₹95,000');
    await expect(essential).toContainText('6 hours a day included');
    await expect(essential).toContainText('One photographer');
    await expect(essential.getByRole('link', { name: 'Estimate this package' })).toHaveAttribute(
      'href',
      /^\/estimate\/\?package=/,
    );
    // after load every price comes from /api/prices
    await expect(page.locator('html')).toHaveAttribute('data-prices-live', 'true');
    await expect(essential.locator('[data-price][data-live="true"]').first()).toHaveText('₹95,000');
    await expect(page.getByText('Quoted by the studio')).toBeVisible();
    await expect(page.getByText('7 days ahead, up to 18 months ahead')).toBeVisible();
    await expect(page.getByText('an advance of 25% of the total')).toBeVisible();
    // the scroll drawing is a motion effect: scan the page the way a reduced-motion visitor gets it
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    await scan(page, '/packages/');
    expect(errors).toEqual([]);
  });

  test('a price the owner changed after the build shows the new figure', async ({ page }) => {
    await page.route('**/api/prices', async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { packages: { basePrice: number }[] };
      body.packages.forEach((p) => (p.basePrice = 123_400_00));
      await route.fulfill({ response: res, json: body });
    });
    await page.goto('/packages/');
    await expect(page.locator('[data-price$=":base"]').first()).toHaveText('₹1,23,400');
  });

  test('add-ons are listed with how they are priced', async ({ page }) => {
    await page.goto('/packages/');
    const row = page.locator('.table li', { hasText: 'Film crew' });
    await expect(row).toContainText('₹35,000');
    await expect(row).toContainText('per event day');
  });
});

/** Choose n more free days in the visible month. */
async function pick(page: Page, n: number) {
  const free = page.locator('.cal-day:not([disabled]):not(.is-on)');
  await expect(free.first()).toBeVisible();
  for (let i = 0; i < n; i++) await free.first().click();
}
const total = (page: Page) => page.locator('[data-total]');

test.describe('estimator', () => {
  test('works out the price live: days, hours, add-ons and travel', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/estimate/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Work out the price of your day');
    await expect(page.getByText('Choose your package and dates to see the price.')).toBeVisible();

    await page.getByLabel('Essential', { exact: false }).check();
    await pick(page, 1);
    await expect(total(page)).toHaveText('₹95,000');
    await expect(page.getByText('Advance to hold the dates:')).toContainText('₹23,750');

    await pick(page, 1);
    await expect(total(page)).toHaveText('₹1,40,000'); // + one more day, ₹45,000

    await page.getByRole('button', { name: 'One hour more' }).click();
    await page.getByRole('button', { name: 'One hour more' }).click();
    await expect(page.getByRole('status').filter({ hasText: '8 hours' })).toBeVisible();
    await expect(total(page)).toHaveText('₹1,56,000'); // 2 extra hours x 2 days x ₹4,000

    await page.getByLabel('Film crew', { exact: false }).check();
    await expect(total(page)).toHaveText('₹2,26,000'); // 2 days x ₹35,000

    await page.getByLabel('Up to 50 km').check();
    await expect(total(page)).toHaveText('₹2,28,000');

    // the summary lists every line
    await page.getByText('How this adds up').click();
    await expect(page.locator('.est-lines li')).toHaveCount(5);
    expect(errors).toEqual([]);
  });

  test('a quoted travel zone says + travel and never shows a zero', async ({ page }) => {
    await page.goto('/estimate/');
    await page.getByLabel('Essential', { exact: false }).check();
    await pick(page, 1);
    await page.getByLabel('Outstation').check();
    await expect(page.locator('.est-plus')).toHaveText('+ travel');
    await expect(page.getByText('Travel: quoted by the studio')).toBeVisible();
    await expect(total(page)).toHaveText('₹95,000');
    await page.getByText('How this adds up').click();
    await expect(page.locator('.est-lines li', { hasText: 'Travel' })).toContainText('Quoted');
    await expect(page.locator('.est-lines li', { hasText: 'Travel' })).not.toContainText('₹0');
  });

  test('closed dates, past dates and dates beyond the window cannot be chosen', async ({ page }) => {
    await page.goto('/estimate/');
    await page.getByLabel('Signature', { exact: false }).check(); // Premium tier: closed on 5 March 2027
    // go forward to March 2027
    const next = page.getByRole('button', { name: 'Next month' });
    for (
      let i = 0;
      i < 24 && !(await page.locator('.cal-title').textContent())?.includes('March 2027');
      i++
    ) {
      await next.click();
    }
    await expect(page.locator('.cal-title')).toHaveText('March 2027');
    await expect(page.getByRole('button', { name: '5 Mar 2027, not available', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: '4 Mar 2027, available', exact: true })).toBeEnabled();
    // the first month: nothing before today plus 7 days is open
    const back = page.getByRole('button', { name: 'Previous month' });
    while (await back.isEnabled()) await back.click();
    await expect(page.locator('.cal-day').first()).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Previous month' })).toBeDisabled();
  });

  test('a tier limited to one booking a day still shows the day as free', async ({ page }) => {
    await page.goto('/estimate/');
    await page.getByLabel('Essential', { exact: false }).check(); // Standard tier: two teams, limit 1 on 6 March 2027
    const next = page.getByRole('button', { name: 'Next month' });
    for (
      let i = 0;
      i < 24 && !(await page.locator('.cal-title').textContent())?.includes('March 2027');
      i++
    ) {
      await next.click();
    }
    await expect(page.getByRole('button', { name: '6 Mar 2027, available', exact: true })).toBeEnabled();
    const res = await page.request.get(
      '/api/availability?package=' + (await packageId(page)) + '&from=2027-03-06&to=2027-03-06',
    );
    expect((await res.json()).dates[0].free).toBe(1);
  });

  test('changing the package starts the dates and add-ons again', async ({ page }) => {
    await page.goto('/estimate/');
    await page.getByLabel('Essential', { exact: false }).check();
    await pick(page, 1);
    await expect(total(page)).toBeVisible();
    await page.getByLabel('Signature', { exact: false }).check();
    await expect(page.locator('.est-days li')).toHaveCount(0);
    await expect(page.getByText('Choose your package and dates to see the price.')).toBeVisible();
  });

  test('the main button hands the choice on', async ({ page }) => {
    await page.goto('/estimate/');
    await page.getByLabel('Essential', { exact: false }).check();
    await pick(page, 1);
    await expect(total(page)).toBeVisible();
    await page.getByRole('button', { name: 'Book these dates' }).click();
    await expect(page).toHaveURL(/\/book\/\?.*step=details/);
    await expect(page.getByRole('heading', { name: 'Your details' })).toBeVisible();
    const saved = await page.evaluate(() => sessionStorage.getItem('studio-estimate'));
    expect(JSON.parse(saved!)).toMatchObject({ hours: 6, travelZone: 'Within the city', days: [{}] });
  });

  test('the choices live in the address: a refresh and Back from the next page keep them', async ({
    page,
  }) => {
    await page.goto('/estimate/');
    await page.getByLabel('Essential', { exact: false }).check();
    await pick(page, 2);
    await page.getByRole('button', { name: 'One hour more' }).click();
    await page.getByLabel('Film crew', { exact: false }).check();
    await page.getByLabel('Up to 50 km').check();
    await expect(total(page)).toHaveText('₹2,20,000');
    await expect(page).toHaveURL(/\?package=.*&days=.*&hours=7&addons=.*&zone=Up\+to\+50\+km/);

    await page.reload(); // refresh
    await expect(page.getByLabel('Essential', { exact: false })).toBeChecked();
    await expect(page.locator('.est-days li')).toHaveCount(2);
    await expect(page.getByRole('status').filter({ hasText: '7 hours' })).toBeVisible();
    await expect(page.getByLabel('Film crew', { exact: false })).toBeChecked();
    await expect(page.getByLabel('Up to 50 km')).toBeChecked();
    await expect(total(page)).toHaveText('₹2,20,000');

    await page.getByRole('button', { name: 'Book these dates' }).click(); // away, then Back
    await expect(page).toHaveURL(/\/book\/\?.*step=details/);
    await page.goBack();
    await expect(page.locator('.est-days li')).toHaveCount(2);
    await expect(total(page)).toHaveText('₹2,20,000');
  });

  test('a made-up address is cleaned: unknown package, add-on, zone and dates are dropped', async ({
    page,
  }) => {
    await page.goto('/estimate/?package=nope&days=2001-01-01,garbage&hours=zzz&addons=ghost&zone=Mars');
    await expect(page.getByLabel('Essential', { exact: false })).toBeChecked();
    await expect(page.locator('.est-days li')).toHaveCount(0);
    await expect(page.getByLabel('Within the city')).toBeChecked();
    await expect(page.getByText('Choose your package and dates to see the price.')).toBeVisible();
    await expect(page).toHaveURL(/\?package=[^&]+&hours=6&zone=Within\+the\+city$/);
  });

  test('passes the accessibility scan with a price on screen', async ({ page }) => {
    await page.goto('/estimate/');
    await page.getByLabel('Essential', { exact: false }).check();
    await pick(page, 1);
    await expect(total(page)).toBeVisible();
    await scan(page, '/estimate/');
  });
});

async function packageId(page: Page) {
  const res = await page.request.get('/api/prices');
  const { packages } = (await res.json()) as { packages: { id: string; basePrice: number }[] };
  return packages.find((p) => p.basePrice === 95_000_00)!.id;
}
