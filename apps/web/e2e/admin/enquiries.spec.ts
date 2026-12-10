import { scan, uniqueIp, unique } from '../app';
import { button, expect, link, notice, test } from './fixtures';

test('a visitor writes from the contact page; the owner sees it and marks it contacted', async ({
  page,
  api,
}, info) => {
  void api; // signs in
  const name = unique(info, 'Guest');
  await page.setExtraHTTPHeaders({ 'CF-Connecting-IP': uniqueIp() });
  await page.goto('/contact/');
  await button(page, 'Send message').click();
  await expect(page.getByLabel('Your name')).toBeFocused();
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Phone').last().fill('98765 01234');
  await page.getByLabel('What is the event?').fill('Wedding');
  await page.getByLabel('City or venue').fill('Puri');
  await scan(page, 'contact with form');
  await expect(async () => {
    await button(page, 'Send message').click();
    await expect(page.getByRole('heading', { name: 'Your message is with us' })).toBeVisible({
      timeout: 2000,
    });
  }).toPass();

  await page.goto('/admin/');
  await page.getByRole('link', { name: /new enquir/ }).click();
  const mine = page.getByRole('listitem').filter({ hasText: name });
  await expect(mine).toContainText('Puri');
  await expect(mine.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', /wa\.me\/919876501234/);
  await mine.getByRole('combobox').selectOption('contacted');
  await expect(notice(page).first()).toContainText('Saved.');
  await expect(mine.getByRole('combobox')).toHaveValue('contacted');
  await expect(link(page, 'More')).toHaveAttribute('aria-current', 'page');
});
