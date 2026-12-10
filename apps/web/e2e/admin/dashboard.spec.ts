import { scan, phoneLayout } from '../app';
import { collectErrors } from '../helpers';
import { button, expect, link, test } from './fixtures';

test('home shows the month, the figures and the money chart, and passes the scan', async ({
  page,
  api,
  isMobile,
}) => {
  void api; // signs in
  const errors = collectErrors(page);
  await page.goto('/admin/');
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
  for (const figure of [
    'Events',
    'Booking value',
    'Received',
    'Balance due',
    'Waiting to be checked',
    'Refunds you owe',
  ])
    await expect(page.locator('.a-stats dt', { hasText: figure }).first()).toBeVisible();

  const month = page.locator('.a-monthbar h2');
  const now = await month.textContent();
  await button(page, 'Next month').click();
  await expect(month).not.toHaveText(now!);
  await button(page, 'Previous month').click();
  await expect(month).toHaveText(now!);

  const bars = page.getByRole('list', { name: /^Money received/ }).getByRole('button');
  await expect(bars).toHaveCount(12);
  await bars.first().click();
  await expect(page.locator('.a-readout')).toContainText('April');
  await page.getByText('Show as a table').click();
  await expect(page.getByRole('row')).toHaveCount(13);

  await phoneLayout(page, isMobile, 'home');
  await scan(page, 'home');
  await link(page, 'Stories').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Stories' })).toBeVisible();
  expect(errors).toEqual([]);
});
