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
    await page.screenshot({ path: `test-results/screenshots/${info.project.name}.png` });
  });
});
