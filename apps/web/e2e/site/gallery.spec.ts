import { expect, test } from '@playwright/test';
import { phoneLayout, scan, uniqueIp } from '../app';
import { collectErrors } from '../helpers';
import { makeGallery } from './galleryKit';

const heart = (name: string) => ({ name: `Select ${name}` });

test('a customer opens the gallery with the PIN, picks photos, and finds them again later', async ({
  page,
  baseURL,
  isMobile,
}, info) => {
  const id = await makeGallery(page, baseURL!, info, { photos: 3, selectionLimit: 1, extraPrice: 50_00 });
  const errors = collectErrors(page);
  await page.setExtraHTTPHeaders({ 'CF-Connecting-IP': uniqueIp() });
  await page.goto(`/gallery/?g=${id}`);
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
  const pin = page.getByLabel('Enter the PIN the studio sent you');
  await pin.fill('000000');
  await page.getByRole('button', { name: 'Open gallery' }).click();
  await expect(page.getByRole('alert')).toContainText('That PIN is not right.');
  await scan(page, 'gallery PIN');
  errors.length = 0; // the browser logs the refused PIN
  await pin.fill('246810');
  await page.getByRole('button', { name: 'Open gallery' }).click();

  const grid = page.getByRole('list', { name: 'Photos' });
  await expect(grid.getByRole('listitem')).toHaveCount(3);
  await expect(page.getByText('0 of 1', { exact: true })).toBeVisible();
  await grid.getByRole('button', heart('IMG_1.webp')).click();
  await grid.getByRole('button', heart('IMG_2.webp')).click();
  await expect(page.getByText('2 of 1', { exact: true })).toBeVisible();
  await expect(page.getByText('1 extra · ₹50')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await phoneLayout(page, isMobile, 'gallery');
  await scan(page, 'gallery');

  await page.getByLabel('Show selected only').check();
  await expect(grid.getByRole('listitem')).toHaveCount(2);
  await page.getByLabel('Show selected only').uncheck();

  await grid.getByRole('button', { name: 'Open IMG_1.webp' }).click();
  const box = page.getByRole('dialog', { name: 'Photo 1 of 3' });
  await expect(box.getByRole('img', { name: 'IMG_1.webp' })).toBeVisible();
  await expect(box.getByRole('button', heart('IMG_1.webp'))).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const third = page.getByRole('dialog', { name: 'Photo 3 of 3' });
  await third.getByRole('button', heart('IMG_3.webp')).click();
  await scan(page, 'gallery photo');
  await page.keyboard.press('Escape');
  await expect(grid.getByRole('button', { name: 'Open IMG_3.webp' })).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();

  // later: the same browser needs no PIN, and the picks are there
  await page.reload();
  await expect(page.getByText('3 of 1', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a gallery of 1,000 photos opens and stays quick to use', async ({ page, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop-chromium' && info.project.name !== 'pixel-7', 'size check');
  const id = await makeGallery(page, baseURL!, info, { photos: 1, selectionLimit: 100, extraPrice: 0 });
  // 1,000 rows for the same two stored files would break the unique names, so the list is padded here
  await page.route(`**/api/galleries/${id}`, async (route) => {
    const res = await route.fetch();
    if (!res.ok()) return route.fulfill({ response: res });
    const data = await res.json();
    const [one] = data.photos;
    data.photos = Array.from({ length: 1000 }, (_, i) => ({
      ...one,
      id: `p${i}`,
      name: `IMG_${i + 1}.webp`,
    }));
    await route.fulfill({ response: res, json: data });
  });
  let thumbs = 0;
  page.on('request', (r) => r.url().includes('/media/g/') && thumbs++);
  await page.setExtraHTTPHeaders({ 'CF-Connecting-IP': uniqueIp() });
  await page.goto(`/gallery/?g=${id}`);
  await page.getByLabel('Enter the PIN the studio sent you').fill('246810');
  await page.getByRole('button', { name: 'Open gallery' }).click();
  await expect(page.getByRole('list', { name: 'Photos' }).getByRole('listitem')).toHaveCount(1000);
  expect(thumbs).toBeLessThan(200); // only what is near the screen
  const started = Date.now();
  await page.getByRole('button', heart('IMG_1.webp')).click();
  await expect(page.getByText('1 of 100', { exact: true })).toBeVisible();
  expect(Date.now() - started).toBeLessThan(3000);
});
