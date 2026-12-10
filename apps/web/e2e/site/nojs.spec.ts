import { test, expect } from '@playwright/test';

test.describe('JavaScript disabled', () => {
  test('headline, photos and booking numbers are visible', async ({ page }, info) => {
    await page.goto('/demo');
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.locator('h1')).toContainText('Stories told in the light');
    await expect(page.locator('#intro-cover')).toHaveCount(0);
    const photos = page.locator('.grid__item img');
    await expect(photos).toHaveCount(12);
    for (let i = 0; i < 12; i++) await expect(photos.nth(i)).toBeVisible();
    await expect(page.locator('.hero__img')).toHaveCSS('filter', 'none');
    await expect(page.locator('.card').first()).toBeVisible();
    await expect(page.locator('.print').first()).toBeVisible();
    await expect(page.locator('[data-bk-days]')).toContainText('14 Feb 2027');
    await expect(page.locator('[data-bk-total]')).toHaveText('₹1,85,000');
    await expect(page.locator('[data-bk-advance]')).toHaveText('₹46,250');
    await page.screenshot({ path: info.outputPath(`${info.project.name}.png`) });
  });
});

test.describe('public pages without JavaScript', () => {
  const PAGES = [
    '/',
    '/portfolio/',
    '/portfolio/weddings/',
    '/stories/anaya-and-rohan/',
    '/films/',
    '/packages/',
    '/about/',
    '/contact/',
  ];
  for (const path of PAGES) {
    test(`${path}: heading, content and contact buttons are there`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.locator('.contact-fab a[href^="https://wa.me/"]')).toBeVisible();
      for (const img of await page.locator('main img:not(.lb__img)').all()) {
        await img.scrollIntoViewIfNeeded();
        await expect(img).toBeVisible();
      }
    });
  }

  test('the booking pages say they need JavaScript and offer another way', async ({ page }) => {
    await page.goto('/book/');
    await expect(page.locator('.nojs')).toContainText('Booking online needs JavaScript.');
    await page.goto('/booking/');
    await expect(page.locator('.nojs')).toContainText('This page needs JavaScript to show your booking.');
  });

  test('the packages page shows every price and add-on without JavaScript', async ({ page }) => {
    await page.goto('/packages/');
    const essential = page.locator('ol[data-draw] > li', { hasText: 'Essential' });
    await expect(essential).toBeVisible();
    await expect(essential).toContainText('From ₹95,000');
    await expect(essential).toContainText('Each more day ₹45,000');
    await expect(page.locator('.table li', { hasText: 'Film crew' })).toContainText('₹35,000');
    await expect(page.getByText('Quoted by the studio')).toBeVisible();
    for (const li of await page.locator('ol[data-draw] > li').all()) await expect(li).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-prices-live', 'true');
  });

  test('the estimate page explains that it needs JavaScript and points to the prices', async ({ page }) => {
    await page.goto('/estimate/');
    await expect(page.locator('.nojs')).toContainText('The estimate needs JavaScript.');
    await expect(page.locator('.nojs a').first()).toHaveAttribute('href', '/packages/');
  });

  test('photos open as plain links and films link out', async ({ page }) => {
    await page.goto('/stories/anaya-and-rohan/');
    await expect(page.locator('.grid__item img')).toHaveCount(6);
    await expect(page.locator('.grid__item').first()).toHaveAttribute('href', /-2048\.webp$/);
    await page.goto('/films/');
    await expect(page.locator('.film__play').first()).toHaveAttribute(
      'href',
      /^https:\/\/(youtu\.be|vimeo\.com)\//,
    );
  });
});
