import { expect, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { spawnSync } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { signIn, uniqueIp } from '../app';
import { makeGallery } from '../site/galleryKit';

// Phase 6 "done when": a customer picks 100 of 1,000, and the studio ends up with those 100 originals in a folder.
test('100 photos picked out of 1,000 reach the studio as copied originals', async ({
  page,
  baseURL,
}, info) => {
  test.setTimeout(600_000);
  const id = await makeGallery(page, baseURL!, info, { photos: 1000, selectionLimit: 80, extraPrice: 5000 });

  // ---------------- the customer
  await page.setExtraHTTPHeaders({ 'CF-Connecting-IP': uniqueIp() });
  await page.goto(`/gallery/?g=${id}`);
  await page.getByLabel('Enter the PIN the studio sent you').fill('246810');
  await page.getByRole('button', { name: 'Open gallery' }).click();
  const hearts = page.getByRole('list', { name: 'Photos' }).getByRole('button', { name: /^Select / });
  await expect(hearts).toHaveCount(1000);
  for (let i = 0; i < 100; i++) await hearts.nth(i * 10).click();
  await expect(page.getByText('100 of 80', { exact: true })).toBeVisible();
  await expect(page.getByText('20 extra · ₹1,000')).toBeVisible();
  await page.getByRole('button', { name: 'Send my selection' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Send to the studio' }).click();
  await expect(page.getByText('You sent your choice to the studio on')).toContainText('₹1,000');

  // ---------------- the studio
  await signIn(page, baseURL!);
  await page.goto(`/admin/galleries/${id}`);
  const panel = page.getByRole('region', { name: 'Selected photos' });
  await expect(panel.getByRole('heading', { name: 'Selected photos (100)' })).toBeVisible();
  await panel.getByRole('checkbox').first().check();
  await panel.getByLabel('Print size').fill('8x12');
  await panel.getByRole('button', { name: 'Set for ticked' }).click();
  await expect(
    panel.getByRole('list', { name: 'Picked photos' }).getByRole('listitem').first(),
  ).toContainText('8x12');

  const waiting = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Download selection kit' }).click();
  const kit = unzipSync(await readFile(await (await waiting).path()));
  const csv = strFromU8(kit['selection.csv']!);
  expect(csv.trim().split('\r\n')).toHaveLength(101); // the heading and 100 photos

  // ---------------- on the studio's computer: 1,000 originals, one with its RAW file
  test.skip(process.platform !== 'win32', 'the kit is a Windows script');
  const originals = info.outputPath('Originals (card 1)');
  await mkdir(originals, { recursive: true });
  for (let i = 1; i <= 1000; i++) await writeFile(join(originals, `IMG_${i}.JPG`), `photo ${i}`);
  await writeFile(join(originals, 'IMG_1.CR3'), 'raw');
  for (const [name, bytes] of Object.entries(kit)) await writeFile(join(originals, name), bytes);
  const run = spawnSync('cmd.exe', ['/d', '/c', `""${join(originals, 'Copy selected photos.bat')}""`], {
    input: '\r\n',
    encoding: 'utf8',
    windowsVerbatimArguments: true,
    timeout: 120_000,
  });
  expect(run.stdout).toContain('101 files copied.');
  expect(run.stdout).not.toContain('NOT found');
  const folder = (await readdir(originals)).find((f) => f.startsWith('Selected - '))!;
  const copied = await readdir(join(originals, folder), { recursive: true });
  expect(copied.filter((f) => /\.(JPG|CR3)$/.test(f))).toHaveLength(101);
  expect((await readdir(originals)).filter((f) => f.startsWith('IMG_'))).toHaveLength(1001); // untouched
});
