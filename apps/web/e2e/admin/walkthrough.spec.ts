/**
 * The owner's walkthrough of the dashboard (added with Refactor 8/9, when admin data moved to TanStack Query):
 * session expiry, lockout, a price change that reaches the estimator, a photo's focus point, data that stays
 * fresh after changes made elsewhere, and every screen loading clean (no console errors, no failed requests).
 * Screenshots of every screen go to tmp/admin-check/ (git-ignored) at the repository root.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { credentials, uniqueIp, unique } from '../app';
import { button, expect, filePicker, galleryFiles, link, notice, ownStory, test } from './fixtures';

const SHOTS = resolve(process.cwd(), '../../tmp/admin-check');

/** Console errors, page errors and failed or 4xx/5xx requests while a screen is open. */
function watch(page: Page) {
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) =>
    problems.push(`failed: ${r.method()} ${r.url()} ${r.failure()?.errorText}`),
  );
  page.on(
    'response',
    (r) => r.status() >= 400 && problems.push(`${r.status()}: ${r.request().method()} ${r.url()}`),
  );
  return problems;
}

const SCREENS = [
  ['home', '/admin/', 'Home'],
  ['stories', '/admin/stories', 'Stories'],
  ['new-story', '/admin/stories/new', 'New story'],
  ['categories', '/admin/categories', 'Categories'],
  ['films', '/admin/films', 'Films'],
  ['calendar', '/admin/calendar', 'Calendar'],
  ['bookings', '/admin/bookings', 'Bookings'],
  ['quote-requests', '/admin/quotes', 'Quote requests'],
  ['ledger', '/admin/ledger', 'Payments ledger'],
  ['enquiries', '/admin/enquiries', 'Enquiries'],
  ['new-booking', '/admin/bookings/new', 'New booking'],
  ['packages', '/admin/packages', 'Packages'],
  ['addons', '/admin/addons', 'Add-ons'],
  ['teams', '/admin/teams', 'Teams'],
  ['dates', '/admin/dates', 'Dates'],
  ['pricing-rules', '/admin/pricing', 'Rules'],
  ['payments-settings', '/admin/payments', 'Payments and bookings'],
  ['more', '/admin/more', 'More'],
  ['testimonials', '/admin/testimonials', 'Testimonials'],
  ['settings', '/admin/settings', 'Studio details'],
  ['account', '/admin/account', 'Password'],
] as const;

test.describe('admin walkthrough', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop walkthrough');

  test('every screen loads with no console errors and no failed requests; a screenshot of each', async ({
    page,
    api,
  }) => {
    void api; // signs in
    mkdirSync(SHOTS, { recursive: true });
    const problems = watch(page);
    for (const [name, path, h1] of SCREENS) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: h1 })).toBeVisible();
      await expect(page.getByText('Loading…')).toHaveCount(0);
      await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
    }
    // a story editor and a category's photos
    const story = await ownStory(api, unique(test.info(), 'Shot'));
    try {
      await page.goto(`/admin/stories/${story.id}`);
      await expect(page.getByRole('heading', { level: 1, name: /Shot/ })).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/story-editor.png`, fullPage: true });
    } finally {
      await story.remove();
    }
    // the sign-in screen
    await page.context().clearCookies();
    await page.goto('/admin/');
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/sign-in.png`, fullPage: true });
    // the one request that is allowed to fail: "who am I?" with no session
    expect(problems.filter((p) => !p.includes('/api/admin/auth/me') && !p.includes('401'))).toEqual([]);
  });

  test('session expiry: delete the cookie, click something, land on the sign-in screen', async ({
    page,
    api,
  }) => {
    void api;
    await page.goto('/admin/');
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await page.context().clearCookies();
    await link(page, 'Categories').click();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    // and signing in again works
    const { email, password } = credentials();
    await page.setExtraHTTPHeaders({ 'CF-Connecting-IP': uniqueIp() });
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await button(page, 'Sign in').click();
    // back on the screen the owner was on
    await expect(page.getByRole('heading', { level: 1, name: 'Categories' })).toBeVisible();
  });

  test('too many wrong passwords lock the account, with a message (a made-up address, never the real admin)', async ({
    page,
    baseURL,
  }, info) => {
    const email = `nobody-${Date.now().toString(36)}-${info.project.name}@example.com`;
    for (let i = 0; i < 10; i++) {
      const res = await page.request.post('/api/admin/auth/login', {
        data: { email, password: 'wrong-wrong-wrong' },
        headers: { Origin: baseURL!, 'CF-Connecting-IP': uniqueIp() },
      });
      expect(res.status()).toBe(401);
    }
    await page.setExtraHTTPHeaders({ 'CF-Connecting-IP': uniqueIp() });
    await page.goto('/admin/');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('wrong-wrong-wrong');
    await button(page, 'Sign in').click();
    await expect(page.getByRole('alert').filter({ hasText: /too many|locked|try again/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  });

  test('change a price, save, and the estimator shows the new price', async ({ page, api }) => {
    const price = (v: string) =>
      page
        .getByRole('button', { name: /Essential/ })
        .click()
        .then(async () => {
          const dialog = page.getByRole('dialog', { name: 'Edit package' });
          await dialog.getByLabel('Price for the first day (₹)').fill(v);
          await dialog.getByRole('button', { name: 'Save' }).click();
        });
    void api;
    await page.goto('/admin/packages');
    await price('99000');
    try {
      await expect(page.getByRole('button', { name: /Essential/ })).toContainText('₹99,000'); // fresh after save
      await page.goto('/estimate/');
      await page.getByLabel('Essential', { exact: false }).check();
      const free = page.locator('.cal-day:not([disabled]):not(.is-on)');
      await expect(free.first()).toBeVisible();
      await free.first().click();
      await expect(page.locator('[data-total]')).toHaveText('₹99,000');
    } finally {
      await page.goto('/admin/packages');
      await price('95000');
      await expect(page.getByRole('button', { name: /Essential/ })).toContainText('₹95,000');
    }
  });

  test('upload a photo, set its focus point, and the previews follow it', async ({ page, api }, info) => {
    const story = await ownStory(api, unique(info, 'Focus'));
    try {
      await page.goto(`/admin/stories/${story.id}`);
      const files = await galleryFiles();
      await filePicker(page).setInputFiles([files.png]);
      await expect(page.locator('.a-photo img[src]')).toHaveCount(1, { timeout: 45_000 });
      await button(page, 'Options for photo 1').click();
      const dialog = page.getByRole('dialog');
      const slot = dialog.locator('.a-focus__slot img').first();
      const before = await slot.evaluate((e) => getComputedStyle(e).objectPosition);
      await dialog.getByLabel('Left to right').fill('10');
      await dialog.getByLabel('Top to bottom').fill('90');
      await expect(slot).not.toHaveCSS('object-position', before); // the preview moved at once
      await dialog.getByRole('button', { name: 'Save focus point' }).click();
      await expect(notice(page).first()).toBeVisible();
      const detail = await api<{ photos: { focalX: number; focalY: number }[] }>(
        'GET',
        `/stories/${story.id}`,
      );
      expect(detail.photos[0]).toMatchObject({ focalX: 0.1, focalY: 0.9 });
      await page.reload();
      await button(page, 'Options for photo 1').click();
      await expect(page.getByRole('dialog').getByLabel('Left to right')).toHaveValue('10');
    } finally {
      await story.remove();
    }
  });

  test('data changed elsewhere is there on the next visit (no stale cache), and after a save', async ({
    page,
    api,
  }, info) => {
    const cat = unique(info, 'Fresh cat');
    const who = unique(info, 'Fresh client');
    await page.goto('/admin/categories');
    await expect(page.getByRole('heading', { level: 1, name: 'Categories' })).toBeVisible();
    await link(page, 'Films').click(); // leave; the categories are now cached
    await expect(page.getByRole('heading', { level: 1, name: 'Films' })).toBeVisible();

    const made = await api<{ id: string }>('POST', '/categories', { name: cat });
    const t = await api<{ id: string }>('POST', '/testimonials', {
      name: who,
      text: 'Lovely work',
      eventType: null,
      visible: true,
    });
    try {
      await link(page, 'Categories').click();
      await expect(page.getByText(cat)).toBeVisible(); // not the cached list
      await page.goto('/admin/testimonials');
      await expect(page.getByText(who)).toBeVisible();
    } finally {
      await api('DELETE', `/testimonials/${t.id}`);
      await api('DELETE', `/categories/${made.id}`);
    }
    await page.goto('/admin/categories');
    await expect(page.getByText(cat)).toHaveCount(0); // and gone again
  });
});
