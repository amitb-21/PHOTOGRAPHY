import { addDays, todayIST } from '@studio/booking-core';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { scan, unique } from '../app';
import { button, customerBooks, expect, galleryFiles, link, notice, shop, test } from './fixtures';

test('the owner creates a photo gallery for a confirmed booking and changes its settings', async ({
  page,
  api,
}, info) => {
  const name = unique(info, 'Couple');
  const packageId = await shop(api, unique(info, 'Photos'));
  const { code } = await customerBooks(page, packageId, addDays(todayIST(), 45), name);
  const { items } = await api<{ items: { id: string }[] }>('GET', `/bookings?q=${code}`);
  const detail = await api<{ payments: { id: string }[] }>('GET', `/bookings/${items[0]!.id}`);
  await api('POST', `/payments/${detail.payments[0]!.id}/verify`, {});
  await page.goto(`/admin/bookings/${items[0]!.id}`);
  await button(page, 'Create photo gallery').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('PIN')).toHaveValue(/^\d{6}$/);
  await dialog.getByLabel('PIN').fill('246810');
  await dialog.getByLabel('Photos included').fill('80');
  await dialog.getByLabel('Price for each extra photo (₹)').fill('50');
  await scan(page, 'create gallery');
  await button(dialog, 'Create gallery').click();

  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByLabel('PIN')).toHaveValue('246810');
  await expect(page.getByLabel('Photos included')).toHaveValue('80');
  await page.getByLabel('Limit how many photos they can pick for free').uncheck();
  await expect(page.getByLabel('Photos included')).toHaveCount(0);
  await button(page, 'Save settings').click();
  await expect(notice(page).first()).toContainText('Saved.');
  await scan(page, 'gallery');

  // upload a folder: two photos, a RAW file that is left out, and one that is not really a photo
  const files = await galleryFiles();
  const dir = info.outputPath('Shoot');
  await mkdir(join(dir, 'Haldi'), { recursive: true });
  await writeFile(join(dir, 'Haldi', 'IMG_0001.jpg'), files.jpeg.buffer);
  await writeFile(join(dir, 'IMG_0002.png'), files.png.buffer);
  await writeFile(join(dir, 'IMG_0002.CR3'), 'raw');
  await writeFile(join(dir, 'broken.jpg'), 'not a photo');
  const chooser = page.locator('input[webkitdirectory]');
  const sent: string[] = [];
  page.on('request', (r) => r.method() === 'PUT' && sent.push(r.url()));
  await chooser.setInputFiles(dir);
  const progress = page.locator('.a-progress');
  await expect(progress.getByRole('status')).toContainText('2 of 3 in the gallery', { timeout: 30_000 });
  await expect(progress).toContainText('1 other files (not photos) were left out.');
  await expect(progress).toContainText('broken.jpg');
  await expect(page.getByText('Open', { exact: true }).locator('..')).toContainText('2 photos');
  expect(sent).toHaveLength(4); // a preview and a thumbnail each
  await scan(page, 'gallery with an upload');

  // the same folder in a new tab: nothing is sent again
  await page.reload();
  sent.length = 0;
  await chooser.setInputFiles(dir);
  await expect(progress).toContainText('2 were already uploaded.');
  expect(sent).toHaveLength(0);

  // share: WhatsApp carries the link and PIN, and the email button sends
  const whatsapp = page.getByRole('link', { name: 'Send on WhatsApp' });
  await expect(whatsapp).toHaveAttribute('href', /wa\.me\/919876543210/);
  expect(decodeURIComponent((await whatsapp.getAttribute('href'))!)).toMatch(/\/gallery\/\?g=.*PIN: 246810/s);
  await button(page, 'Email the customer').click();
  await expect(notice(page).first()).toContainText('Emailed to meera@example.com');

  await link(page, 'More').click();
  await link(page, 'Photo galleries').click();
  await expect(page.getByRole('listitem').filter({ hasText: name })).toContainText('Open · 2 photos');
});
