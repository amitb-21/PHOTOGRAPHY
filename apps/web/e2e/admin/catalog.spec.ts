import { phoneLayout, scan, unique } from '../app';
import { collectErrors } from '../helpers';
import { button, expect, test } from './fixtures';

const SCREENS = [
  { path: '/admin/packages', h1: 'Packages' },
  { path: '/admin/addons', h1: 'Add-ons' },
  { path: '/admin/teams', h1: 'Teams' },
  { path: '/admin/dates', h1: 'Dates' },
  { path: '/admin/pricing', h1: 'Rules' },
];

test.describe('packages and availability screens', () => {
  for (const { path, h1 } of SCREENS) {
    test(`${path}: loads from its own address, passes the scan`, async ({ page, api, isMobile }) => {
      void api; // signs in
      const errors = collectErrors(page);
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: h1 })).toBeVisible();
      await expect(page.getByText('Loading…')).toHaveCount(0);
      await expect(page).toHaveTitle(`${h1} — Studio admin`);
      await expect(page.getByRole('navigation', { name: 'Packages and availability' })).toBeVisible();
      await phoneLayout(page, isMobile, path);
      await scan(page, path);
      expect(errors.filter((e) => !e.includes('401'))).toEqual([]);
    });
  }

  test('a package: add it, edit its price, see the live price change, hide it, delete it', async ({
    page,
    api,
  }, info) => {
    const name = unique(info, 'Pkg');
    await page.goto('/admin/packages');
    await button(page, 'Add package').click();
    const dialog = page.getByRole('dialog', { name: 'New package' });
    await dialog.getByLabel('Name').fill(name);
    await dialog.getByLabel('Price for the first day (₹)').fill('72500');
    await dialog.getByLabel('Hours included each day').fill('5');
    await dialog.getByLabel('Each more day (₹)').fill('30000');
    await dialog.getByLabel('What is included').fill('One photographer\nEdited gallery');
    // the preview shows what the site will show
    await expect(dialog.getByLabel('How it looks on the site')).toContainText('From ₹72,500 · 5 hours a day');
    await expect(dialog.getByText('Applies to new bookings only.')).toBeVisible();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Saved.').first()).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp(name) })).toContainText('₹72,500');

    const before = (await api<{ priceVersion: number }>('GET', '/pricing-settings')).priceVersion;
    await page.getByRole('button', { name: new RegExp(name) }).click();
    await page
      .getByRole('dialog', { name: 'Edit package' })
      .getByLabel('Price for the first day (₹)')
      .fill('80000');
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: new RegExp(name) })).toContainText('₹80,000');
    const live = await (await page.request.get('/api/prices')).json();
    expect(live.priceVersion).toBeGreaterThan(before);
    expect(live.packages.some((p: { basePrice: number }) => p.basePrice === 80_000_00)).toBe(true);

    // hidden: gone from the live prices
    await page.getByRole('button', { name: new RegExp(name) }).click();
    await page.getByRole('dialog').getByLabel('Show on the site').uncheck();
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: new RegExp(name) })).toContainText('Hidden');
    const hidden = await (await page.request.get('/api/prices')).json();
    expect(hidden.packages.some((p: { basePrice: number }) => p.basePrice === 80_000_00)).toBe(false);

    await page.getByRole('button', { name: new RegExp(name) }).click();
    await page.getByRole('button', { name: 'Delete package' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete package' }).click();
    await expect(page.getByRole('button', { name: new RegExp(name) })).toHaveCount(0);
  });

  test('a price that is not a number is explained, not saved', async ({ page, api }) => {
    void api;
    await page.goto('/admin/packages');
    await button(page, 'Add package').click();
    const dialog = page.getByRole('dialog', { name: 'New package' });
    await dialog.getByLabel('Name').fill('Broken');
    await dialog.getByLabel('Price for the first day (₹)').fill('about a lakh');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Enter the package price in rupees');
  });

  test('an add-on: priced per unit, offered with one package', async ({ page, api }, info) => {
    void api;
    const name = unique(info, 'Extra');
    await page.goto('/admin/addons');
    await button(page, 'Add add-on').click();
    const dialog = page.getByRole('dialog', { name: 'New add-on' });
    await dialog.getByLabel('Name').fill(name);
    await dialog.getByLabel('How it is priced').selectOption('per_unit');
    await dialog.getByLabel('Price (₹)').fill('900');
    await dialog.getByLabel('Heirloom').check();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: new RegExp(name) })).toContainText('₹900 each');
    const pub = await (await page.request.get('/api/public/packages')).json();
    const heirloom = pub.packages.find((p: { name: string }) => p.name === 'Heirloom');
    const essential = pub.packages.find((p: { name: string }) => p.name === 'Essential');
    const addon = pub.addons.find((a: { name: string }) => a.name === name);
    expect(heirloom.addonIds).toContain(addon.id);
    expect(essential.addonIds).not.toContain(addon.id);
    await page.getByRole('button', { name: new RegExp(name) }).click();
    await page.getByRole('button', { name: 'Delete add-on' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete add-on' }).click();
    await expect(page.getByRole('button', { name: new RegExp(name) })).toHaveCount(0);
  });

  test('teams are turned off and on, never deleted; a tier with teams cannot be deleted', async ({
    page,
    api,
  }, info) => {
    void api;
    const tier = unique(info, 'Tier');
    await page.goto('/admin/teams');
    await page.getByLabel('New tier').fill(tier);
    await button(page, 'Add tier').click();
    await expect(page.getByRole('heading', { name: tier })).toBeVisible();
    await button(page, `Add team to ${tier}`).click();
    await page.getByRole('dialog').getByLabel('Team name').fill('Night team');
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    const section = page.locator('section.a-tier', { hasText: tier });
    await expect(section).toContainText('1 active team');
    // no delete button for a team; turning it off keeps it listed
    await expect(section.getByRole('button', { name: /delete/i })).toHaveCount(0);
    await section.getByRole('button', { name: 'Turn off Night team' }).click();
    await expect(section).toContainText('0 active teams');
    await expect(section.getByText('Off', { exact: true })).toBeVisible();
    await section.getByRole('button', { name: 'Turn on Night team' }).click();
    await expect(section).toContainText('1 active team');
    // a tier that still has a team offers no delete
    await expect(section.getByRole('button', { name: 'Delete tier' })).toHaveCount(0);
  });

  test('a date: closed, then opened again; the free dates follow', async ({ page, api }) => {
    void api;
    const day = '2027-05-17';
    const pkg = (await (await page.request.get('/api/public/packages')).json()).packages.find(
      (p: { name: string }) => p.name === 'Signature',
    ).id;
    const free = async () =>
      (await (await page.request.get(`/api/availability?package=${pkg}&from=${day}&to=${day}`)).json())
        .dates[0].free;
    expect(await free()).toBe(1);
    await page.goto('/admin/dates');
    await page.getByLabel('Team tier').selectOption({ label: 'Premium' });
    await page.getByLabel('Date', { exact: true }).fill(day);
    await page.getByLabel('Reason (only you see this)').fill('Family wedding');
    await button(page, 'Save date').click();
    await expect(page.getByText('Saved.').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /17 May 2027 Premium/ })).toContainText(
      'Closed · Family wedding',
    );
    expect(await free()).toBe(0);
    await page.getByRole('button', { name: /17 May 2027 Premium/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Open the date' }).click();
    await expect(page.getByRole('button', { name: /17 May 2027 Premium/ })).toHaveCount(0);
    expect(await free()).toBe(1);
  });

  test('rules: change them, then go back to the usual values', async ({ page, api }) => {
    void api;
    await page.goto('/admin/pricing');
    await page.getByLabel('Earliest: days from today').fill('14');
    await page.getByLabel('Furthest: months from today').fill('12');
    await button(page, 'Save rules').click();
    await expect(page.getByText('Saved.').first()).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Earliest: days from today')).toHaveValue('14');
    await button(page, 'Use the usual values').click();
    await expect(page.getByLabel('Earliest: days from today')).toHaveValue('7');
    await expect(page.getByLabel('Furthest: months from today')).toHaveValue('18');
    await expect(page.getByLabel('Percent')).toHaveValue('25');
    await button(page, 'Save rules').click();
    await expect(page.getByText('Saved.').first()).toBeVisible();
  });

  test('travel zones: a quoted zone has no price field', async ({ page, api }) => {
    void api;
    await page.goto('/admin/pricing');
    await button(page, 'Add travel zone').click();
    const zone = page.locator('.a-zone').last();
    await zone.getByLabel(/Zone \d+ name/).fill('Abroad');
    await zone.getByLabel('I quote this one by hand').check();
    await expect(zone.getByLabel('Price (₹)')).toBeDisabled();
    await button(page, 'Save rules').click();
    await expect(page.getByText('Saved.').first()).toBeVisible();
    const pub = await (await page.request.get('/api/prices')).json();
    expect(pub.travelZones.find((z: { name: string }) => z.name === 'Abroad').price).toBeNull();
    // remove it again
    await page.reload();
    await page
      .locator('.a-zone', { has: page.locator('input[value="Abroad"]') })
      .getByRole('button', { name: /Remove zone/ })
      .click();
    await button(page, 'Save rules').click();
    await expect(page.getByText('Saved.').first()).toBeVisible();
  });
});
