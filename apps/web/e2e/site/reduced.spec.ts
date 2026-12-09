import { test, expect } from '@playwright/test';
import { scan } from '../app';
import { collectErrors } from '../helpers';

test.describe('prefers-reduced-motion: reduce', () => {
  test('no intro, no Lenis, no reveals, no petals; everything visible', async ({ page }, info) => {
    const errors = collectErrors(page);
    // The flash layer must never even be created under reduced motion
    await page.addInitScript(() => {
      const w = window as unknown as { __flashSeen: boolean };
      w.__flashSeen = false;
      new MutationObserver(() => {
        if (document.querySelector('.intro__flash, #intro-cover')) w.__flashSeen = true;
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto('/demo');
    await expect(page.locator('.hero__title')).toBeVisible();
    await page.evaluate(() => new Promise((r) => setTimeout(r, 300))); // let any (wrongly) scheduled motion show up
    await expect(page.locator('#intro-cover')).toHaveCount(0);
    await expect(page.locator('.intro__flash')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __flashSeen: boolean }).__flashSeen)).toBe(
      false,
    );
    await expect(page.locator('html')).not.toHaveClass(/lenis/);
    await expect(page.locator('.hero__img')).toHaveCSS('filter', 'none');
    await expect(page.locator('.hero__title')).toBeVisible();
    await expect(page.locator('.hero__cta')).toHaveCSS('opacity', '1');
    await expect(page.locator('.carousel')).not.toHaveClass(/is-arc/);
    await expect(page.locator('[data-prints]')).not.toHaveClass(/is-table|is-pile/);
    await expect(page.locator('.vf-cursor')).toHaveCount(0);
    // No reveal filters on any photo, without even scrolling to them
    const filtered = await page
      .locator('.grid__item img')
      .evaluateAll((imgs) => imgs.filter((i) => getComputedStyle(i).filter !== 'none').length);
    expect(filtered).toBe(0);
    // Booking: instant swap, no petals
    await page.locator('#booking').scrollIntoViewIfNeeded();
    await page.locator('[data-bk-confirm]').click();
    await expect(page.locator('.bk__back')).toBeVisible();
    await expect(page.locator('body > canvas')).toHaveCount(0);
    expect(errors).toEqual([]);
    await page.screenshot({ path: info.outputPath(`${info.project.name}.png`) });
  });
});

test.describe('public pages with reduced motion', () => {
  for (const path of [
    '/',
    '/portfolio/',
    '/stories/anaya-and-rohan/',
    '/films/',
    '/packages/',
    '/about/',
    '/contact/',
  ]) {
    test(`${path}: no smooth scroll, nothing held back, accessible`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.locator('html')).not.toHaveClass(/lenis/);
      expect(
        await page.evaluate(
          () =>
            [...document.images].filter(
              (i) => getComputedStyle(i).filter !== 'none' || i.style.opacity === '0',
            ).length,
        ),
      ).toBe(0);
      await scan(page, path);
      expect(errors).toEqual([]);
    });
  }

  test('the packages list is drawn at once and the estimator total changes without counting', async ({
    page,
  }) => {
    await page.goto('/packages/');
    for (const li of await page.locator('ol[data-draw] > li').all()) {
      await expect(li).toBeVisible();
      await expect(li.getByRole('heading')).toHaveCSS('opacity', '1');
    }
    await page.goto('/estimate/');
    await page.getByLabel('Essential', { exact: false }).check();
    await page.locator('.cal-day:not([disabled])').first().click();
    await expect(page.locator('[data-total]')).toHaveText('₹95,000');
  });

  test('the photo viewer still opens and closes', async ({ page }) => {
    await page.goto('/stories/anaya-and-rohan/');
    await page.locator('.grid__item').first().click();
    const viewer = page.getByRole('dialog', { name: 'Photo viewer' });
    await expect(viewer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(viewer).toBeHidden();
  });
});
