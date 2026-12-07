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
