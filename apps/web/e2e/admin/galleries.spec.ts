import { addDays, todayIST } from '@studio/booking-core';
import { scan, unique } from '../app';
import { button, customerBooks, expect, link, notice, shop, test } from './fixtures';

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

  await link(page, 'More').click();
  await link(page, 'Photo galleries').click();
  await expect(page.getByRole('listitem').filter({ hasText: name })).toContainText('Open · 0 photos');
});
