/**
 * Phase 1 "done when", locally: the owner creates and publishes a story in the admin, the site rebuilds,
 * and the story is on the public site. The rebuild watcher stands in for Cloudflare Pages.
 */
import { imagesLoad, unique } from '../app';
import { button, expect, filePicker, galleryFiles, link, test } from '../admin/fixtures';

test('a story published in the admin appears on the public site', async ({ page, api }, info) => {
  const title = unique(info, 'Live');
  const files = await galleryFiles();

  await page.goto('/admin/stories');
  await link(page, 'New story').click();
  await page.getByLabel('Title').fill(title);
  await page.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Weddings' });
  await button(page, 'Save and add photos').click();
  await filePicker(page).setInputFiles([files.jpeg, files.png]);
  await expect(page.getByText('2 added.')).toBeVisible({ timeout: 45_000 });

  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  expect((await page.request.get(`/stories/${slug}/`)).status()).toBe(404); // a draft is not on the site

  const published = Date.now();
  await button(page, 'Publish').click();
  await expect(page.getByText(/The site updates in about (2|7) minutes\./)).toBeVisible();

  // A save within 2 minutes of the last build waits for the 5-minute job; run that job now instead of waiting.
  await expect
    .poll(
      async () => {
        await page.request.get('/cdn-cgi/local/scheduled?cron=*/5+*+*+*+*');
        return (await page.request.get(`/stories/${slug}/`)).status();
      },
      { timeout: 120_000, intervals: [2000] },
    )
    .toBe(200);
  const seconds = Math.round((Date.now() - published) / 1000);
  info.annotations.push({ type: 'published-to-live', description: `${seconds} s` });
  console.log(`[done-when] ${info.project.name}: on the site ${seconds} s after Publish`);

  await page.goto(`/stories/${slug}/`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  await expect(page.locator('.grid__item img')).toHaveCount(2);
  await imagesLoad(page);
  await page.goto('/portfolio/weddings/');
  await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();

  const { stories } = await api<{ stories: { id: string; title: string }[] }>('GET', '/stories');
  await api('DELETE', `/stories/${stories.find((s) => s.title === title)!.id}`);
});
