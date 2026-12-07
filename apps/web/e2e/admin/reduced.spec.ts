import { scan } from '../app';
import { expect, link, test } from './fixtures';

test('the dashboard works the same with reduced motion', async ({ page, api }) => {
  void api;
  await page.goto('/admin/');
  for (const [tab, heading] of [
    ['Categories', 'Categories'],
    ['Films', 'Films'],
    ['More', 'More'],
    ['Stories', 'Stories'],
  ] as const) {
    await link(page, tab).click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
  await scan(page, 'stories, reduced motion');
});
