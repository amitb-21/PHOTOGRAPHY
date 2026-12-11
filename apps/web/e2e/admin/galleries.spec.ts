import { addDays, todayIST } from '@studio/booking-core';
import { strFromU8, unzipSync } from 'fflate';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { scan, signIn, unique, uniqueIp } from '../app';
import { makeGallery } from '../site/galleryKit';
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
  await expect(chooser).toBeEnabled(); // not until the studio's name, for the watermark, is in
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
  await expect(chooser).toBeEnabled(); // not until the studio's name, for the watermark, is in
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

test('the owner sees a gallery locked by wrong PINs and unlocks it', async ({ page, baseURL }, info) => {
  test.setTimeout(90_000);
  const id = await makeGallery(page, baseURL!, info, { photos: 1, selectionLimit: null, extraPrice: 0 });
  for (let i = 0; i < 50; i++)
    await page.request.post(`/api/galleries/${id}/unlock`, {
      data: { pin: '000000' },
      headers: { Origin: baseURL!, 'CF-Connecting-IP': uniqueIp() },
    });
  await signIn(page, baseURL!);

  await page.goto('/admin/');
  const alert = page.getByRole('region', { name: 'Locked galleries' });
  await expect(alert).toContainText('Gallery locked');
  await alert.locator(`a[href$="/galleries/${id}"]`).click();
  await scan(page, 'locked gallery');
  await button(page, 'Unlock now').click();
  await expect(notice(page).first()).toContainText('Unlocked.');
  await expect(page.getByRole('region', { name: 'Gallery locked' })).toHaveCount(0);
});

test('a stopped upload carries on with only the photos still missing', async ({ page, baseURL }, info) => {
  const id = await makeGallery(page, baseURL!, info, { photos: 0, selectionLimit: null, extraPrice: 0 });
  await signIn(page, baseURL!);
  const { jpeg } = await galleryFiles();
  const dir = info.outputPath('Stopped');
  await mkdir(dir, { recursive: true });
  for (let i = 1; i <= 8; i++) await writeFile(join(dir, `DSC_${i}.jpg`), jpeg.buffer);

  // the line goes quiet after the first two photos
  const done = new Set<string>();
  const photoOf = (url: string) => url.split('/photos/')[1]!.split('/')[0]!;
  await page.route('**/api/admin/galleries/*/photos/**', async (route) => {
    const photo = photoOf(route.request().url());
    if (done.size < 2 || done.has(photo)) {
      done.add(photo);
      await route.continue();
    } // else: never answered
  });
  await page.goto(`/admin/galleries/${id}`);
  const chooser = page.locator('input[webkitdirectory]');
  const progress = page.locator('.a-progress');
  await expect(chooser).toBeEnabled(); // not until the studio's name, for the watermark, is in
  await chooser.setInputFiles(dir);
  await expect(progress).toContainText('2 of 8', { timeout: 30_000 });
  await button(page, 'Stop').click();

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.reload();
  const sent = new Set<string>();
  page.on('request', (r) => r.method() === 'PUT' && sent.add(photoOf(r.url())));
  await expect(chooser).toBeEnabled(); // not until the studio's name, for the watermark, is in
  await chooser.setInputFiles(dir);
  await expect(progress.getByRole('status')).toContainText('8 of 8 in the gallery', { timeout: 30_000 });
  await expect(progress).toContainText('2 were already uploaded.');
  expect(sent.size).toBe(6);
});

test('a real folder dropped on the page uploads, with its subfolders', async ({
  page,
  baseURL,
  browserName,
}, info) => {
  // only Chrome's own protocol can drop real folders from disk; the others need a check by hand
  test.skip(browserName !== 'chromium');
  const id = await makeGallery(page, baseURL!, info, { photos: 0, selectionLimit: null, extraPrice: 0 });
  await signIn(page, baseURL!);
  const { jpeg, png } = await galleryFiles();
  const dir = info.outputPath('Wedding day');
  await mkdir(join(dir, 'Haldi', 'Close ups'), { recursive: true });
  await writeFile(join(dir, 'IMG_1.png'), png.buffer);
  await writeFile(join(dir, 'Haldi', 'IMG_2.jpg'), jpeg.buffer);
  await writeFile(join(dir, 'Haldi', 'Close ups', 'IMG_3.jpg'), jpeg.buffer);
  await writeFile(join(dir, 'Haldi', 'IMG_2.CR3'), 'raw');

  await page.goto(`/admin/galleries/${id}`);
  await expect(page.getByText('Or drag the folder here.')).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const drop = async (x: number, y: number) => {
    const data = { items: [], files: [dir], dragOperationsMask: 1 };
    for (const type of ['dragEnter', 'dragOver', 'drop'] as const)
      await cdp.send('Input.dispatchDragEvent', { type, x, y, data });
  };

  // missing the box must not make the browser open the folder and leave the page
  await drop(5, 5);
  await expect(page).toHaveURL(new RegExp(`/galleries/${id}$`));

  const box = (await page.locator('.a-drop').boundingBox())!;
  await drop(box.x + box.width / 2, box.y + box.height / 2);
  const progress = page.locator('.a-progress');
  await expect(progress.getByRole('status')).toContainText('3 of 3 in the gallery', { timeout: 30_000 });
  await expect(progress).toContainText('1 other files (not photos) were left out.');

  // the same folder chosen with the button is recognised as the same photos
  await page.reload();
  await expect(page.locator('input[webkitdirectory]')).toBeEnabled(); // not until the studio's name, for the watermark, is in
  await page.locator('input[webkitdirectory]').setInputFiles(dir);
  await expect(progress).toContainText('3 were already uploaded.');
});

test('the Choose folder button uploads a folder with its subfolders', async ({ page, baseURL }, info) => {
  const id = await makeGallery(page, baseURL!, info, { photos: 0, selectionLimit: null, extraPrice: 0 });
  await signIn(page, baseURL!);
  const { jpeg, png } = await galleryFiles();
  const dir = info.outputPath('Reception');
  await mkdir(join(dir, 'Stage'), { recursive: true });
  await writeFile(join(dir, 'IMG_1.png'), png.buffer);
  await writeFile(join(dir, 'Stage', 'IMG_2.jpg'), jpeg.buffer);

  await page.goto(`/admin/galleries/${id}`);
  await expect(page.getByText('For large uploads, use Chrome or the Choose folder button.')).toBeVisible();
  await expect(page.locator('input[webkitdirectory]')).toBeEnabled();
  const opened = page.waitForEvent('filechooser');
  await page.getByText('Choose the folder of photos').click();
  await (await opened).setFiles(dir);
  await expect(page.locator('.a-progress').getByRole('status')).toContainText('2 of 2 in the gallery', {
    timeout: 30_000,
  });
});

test('the owner sets print sizes and downloads the kit that copies the originals', async ({
  page,
  baseURL,
}, info) => {
  const id = await makeGallery(page, baseURL!, info, { photos: 3, selectionLimit: null, extraPrice: 0 });
  // the customer picks two
  const headers = { Origin: baseURL!, 'CF-Connecting-IP': uniqueIp() };
  await page.request.post(`/api/galleries/${id}/unlock`, { data: { pin: '246810' }, headers });
  const seen = await (await page.request.get(`/api/galleries/${id}`, { headers })).json();
  const add = seen.photos
    .filter((p: { name: string }) => p.name !== 'IMG_2.webp')
    .map((p: { id: string }) => p.id);
  await page.request.put(`/api/galleries/${id}/selections`, { data: { add, remove: [] }, headers });
  await page.context().clearCookies();
  await signIn(page, baseURL!);

  await page.goto(`/admin/galleries/${id}`);
  const panel = page.getByRole('region', { name: 'Selected photos' });
  await expect(panel.getByRole('heading', { name: 'Selected photos (2)' })).toBeVisible();
  await panel.getByRole('checkbox', { name: /IMG_3\.webp/ }).check();
  await panel.getByLabel('Print size').fill('4x6');
  await panel.getByLabel('Copies').fill('2');
  await button(panel, 'Set for ticked').click();
  await expect(panel.getByRole('listitem').filter({ hasText: 'IMG_3.webp' })).toContainText('4x6 x2');
  await expect(panel.getByRole('listitem').filter({ hasText: 'IMG_1.webp' })).toContainText('No size');
  await scan(page, 'selected photos');

  const steps = page.getByRole('list', { name: 'How to use the kit' });
  await expect(steps).toContainText('More info → Run anyway');
  await expect(steps).toContainText('Properties → tick Unblock');
  const saved = page.waitForEvent('download');
  await button(panel, 'Download selection kit').click();
  const download = await saved;
  expect(download.suggestedFilename()).toMatch(/^Selection kit - .*\.zip$/);
  const files = unzipSync(await readFile(await download.path()));
  expect(Object.keys(files).sort()).toEqual(['Copy selected photos.bat', 'selection.csv']);
  const csv = strFromU8(files['selection.csv']!);
  expect(csv).toMatch(/"IMG_1\.webp","","1","Selected - [^"\\]+"\r\n/);
  expect(csv).toMatch(/"IMG_3\.webp","4x6","2","Selected - [^"]+\\4x6 x2"/);
  expect(csv).not.toContain('IMG_2');
});

test('the owner sends the finished photos and deletes the gallery', async ({ page, baseURL }, info) => {
  const id = await makeGallery(page, baseURL!, info, { photos: 2, selectionLimit: null, extraPrice: 0 });
  await signIn(page, baseURL!);
  await page.goto(`/admin/galleries/${id}`);
  await page.getByLabel('Download link').fill('https://drive.google.com/drive/folders/abc');
  await button(page, 'Save and email the customer').click();
  await expect(notice(page).first()).toContainText('Emailed to');
  await expect(page.getByRole('link', { name: 'Send link on WhatsApp' })).toHaveAttribute(
    'href',
    /wa\.me\/91/,
  );

  await button(page, 'Work done: delete gallery').click();
  const dialog = page.getByRole('dialog');
  await scan(page, 'delete gallery');
  await button(dialog, 'Keep it').click();
  await button(page, 'Work done: delete gallery').click();
  await button(dialog, 'Delete the photos').click();
  await expect(notice(page).first()).toContainText('Gallery deleted.');
  await expect(button(page, 'Work done: delete gallery')).toHaveCount(0);
  await expect(page.getByText('Deleted', { exact: true })).toBeVisible();

  await page.goto('/admin/galleries');
  await expect(page.getByRole('meter', { name: 'Storage used' })).toBeVisible();
  await expect(page.getByText('GB of 10 GB used')).toBeVisible();
  await scan(page, 'galleries and storage');
});
