import { expect, test, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { readFile } from 'node:fs/promises';
import { phoneLayout, scan, signIn, uniqueIp } from '../app';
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
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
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
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  // later: the same browser needs no PIN, and the picks are there
  await page.reload();
  await expect(page.getByText('3 of 1', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a gallery of 1,000 photos opens and stays quick to use', async ({ page, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop-chrome' && info.project.name !== 'pixel-7', 'size check');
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

async function enter(page: Page, id: string) {
  await page.setExtraHTTPHeaders({ 'CF-Connecting-IP': uniqueIp() });
  await page.goto(`/gallery/?g=${id}`);
  await page.getByLabel('Enter the PIN the studio sent you').fill('246810');
  await page.getByRole('button', { name: 'Open gallery' }).click();
  await expect(page.getByRole('list', { name: 'Photos' })).toBeVisible();
}

test('a save the studio refuses does not leave a heart that was never saved', async ({
  page,
  baseURL,
}, info) => {
  const id = await makeGallery(page, baseURL!, info, { photos: 2, selectionLimit: null, extraPrice: 0 });
  await enter(page, id);
  // as when the selection was sent from another phone a moment ago
  await page.route(`**/api/galleries/${id}/selections`, (route) =>
    route.fulfill({
      status: 409,
      json: { error: { code: 'GALLERIES_SUBMITTED', message: 'This selection has been sent.' } },
    }),
  );
  const first = page.getByRole('button', heart('IMG_1.webp'));
  await first.click();
  await expect(page.getByRole('alert')).toContainText('already sent from another device');
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('0 selected', { exact: true })).toBeVisible();
});

test('a heart tapped just before leaving the page is not lost', async ({ page, baseURL }, info) => {
  const id = await makeGallery(page, baseURL!, info, { photos: 2, selectionLimit: null, extraPrice: 0 });
  await enter(page, id);
  await page.getByRole('button', heart('IMG_2.webp')).click();
  await page.goto('/contact/'); // at once, well inside the wait before a save
  await page.goto(`/gallery/?g=${id}`);
  await expect(page.getByText('1 selected', { exact: true })).toBeVisible();
});

test('hearts tapped with no connection are saved when it returns', async ({ page, baseURL }, info) => {
  const id = await makeGallery(page, baseURL!, info, { photos: 2, selectionLimit: null, extraPrice: 0 });
  await enter(page, id);
  const saving = `**/api/galleries/${id}/selections`;
  await page.route(saving, (route) => route.abort('internetdisconnected'));
  await page.getByRole('button', heart('IMG_1.webp')).click();
  await expect(page.getByText('Not saved yet. Trying again…')).toBeVisible();
  await page.unroute(saving);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 40_000 });
  await page.reload();
  await expect(page.getByText('1 selected', { exact: true })).toBeVisible();
});

test('a link to a gallery that is not there says so', async ({ page }) => {
  await page.goto('/gallery/?g=nothing-here');
  await expect(page.getByText('This gallery is not available.')).toBeVisible();
  await page.goto('/gallery/');
  await expect(page.getByText('This gallery is not available.')).toBeVisible();
});

test('a customer sends the selection, and can change it only after the studio reopens it', async ({
  page,
  baseURL,
}, info) => {
  const id = await makeGallery(page, baseURL!, info, { photos: 3, selectionLimit: 1, extraPrice: 5000 });
  await enter(page, id);
  const send = page.getByRole('button', { name: 'Send my selection' });
  await expect(send).toBeDisabled();
  await page.getByRole('button', heart('IMG_1.webp')).click();
  await page.getByRole('button', heart('IMG_3.webp')).click();

  await send.click(); // at once: the picks are saved first
  const confirm = page.getByRole('dialog', { name: 'Send 2 photos?' });
  await expect(confirm).toContainText('₹50 is added to your booking balance');
  await expect(confirm.getByRole('list', { name: 'Your picks' }).getByRole('img')).toHaveCount(2);
  await scan(page, 'send dialog');
  await confirm.getByRole('button', { name: 'Keep choosing' }).click();
  await expect(page.getByRole('button', { name: 'Send my selection' })).toBeFocused();
  await send.click();
  await confirm.getByRole('button', { name: 'Send to the studio' }).click();

  await expect(page.getByText('You sent your choice to the studio on')).toContainText('₹50 for extra photos');
  await expect(page.getByText('You sent your choice to the studio on')).toBeFocused();
  await expect(page.getByRole('list', { name: 'Photos' }).getByRole('listitem')).toHaveCount(2);
  await expect(page.getByRole('button', heart('IMG_1.webp'))).toHaveCount(0);
  await expect(send).toHaveCount(0);
  await scan(page, 'sent selection');

  // the studio opens it again
  await signIn(page, baseURL!);
  await page.goto(`/admin/galleries/${id}`);
  await expect(page.getByRole('region', { name: 'Sent selection' })).toContainText('2 photos');
  await page.getByRole('button', { name: 'Reopen for changes' }).click();
  await expect(page.getByRole('region', { name: 'Sent selection' })).toHaveCount(0);

  await page.goto(`/gallery/?g=${id}`);
  await expect(page.getByRole('button', heart('IMG_1.webp'))).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Send my selection' })).toBeEnabled();
});

test('a customer downloads one photo or the whole selection, unless the studio switched it off', async ({
  page,
  baseURL,
}, info) => {
  const id = await makeGallery(page, baseURL!, info, { photos: 3, selectionLimit: null, extraPrice: 0 });
  await enter(page, id);
  const all = page.getByRole('button', { name: 'Download my selection' });
  await expect(all).toHaveCount(0); // nothing picked yet
  await page.getByRole('button', heart('IMG_1.webp')).click();
  await page.getByRole('button', heart('IMG_3.webp')).click();

  let waiting = page.waitForEvent('download');
  await all.click();
  const zip = await waiting;
  expect(zip.suggestedFilename()).toBe('My photos.zip');
  const files = unzipSync(await readFile(await zip.path()));
  expect(Object.keys(files).sort()).toEqual(['IMG_1.jpg', 'IMG_3.jpg']);
  expect([...files['IMG_1.jpg']!.slice(0, 3)]).toEqual([0xff, 0xd8, 0xff]); // a real JPG

  await page.getByRole('button', { name: 'Open IMG_2.webp' }).click();
  waiting = page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button', { name: 'Download' }).click();
  expect((await waiting).suggestedFilename()).toBe('IMG_2.jpg');

  // the studio switches downloads off
  await signIn(page, baseURL!);
  const res = await page.request.put(`/api/admin/galleries/${id}`, {
    data: { pin: '246810', selectionLimit: null, extraPrice: 0, downloads: false },
    headers: { Origin: baseURL! },
  });
  expect(res.ok()).toBe(true);
  await page.goto(`/gallery/?g=${id}`);
  await expect(page.getByText('2 selected', { exact: true })).toBeVisible();
  await expect(all).toHaveCount(0);
  await page.getByRole('button', { name: 'Open IMG_2.webp' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Download' })).toHaveCount(0);
});
