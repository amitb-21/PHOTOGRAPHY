import { scan, unique } from '../app';
import { expect, filePicker, galleryFiles, notice, ownStory, test } from './fixtures';

test.describe('photos of a category', () => {
  test('open a category, edit a photo from there, make it the category cover', async ({
    page,
    api,
  }, info) => {
    const name = unique(info, 'CatPhotos');
    const story = await ownStory(api, name);
    try {
      await page.goto(`/admin/stories/${story.id}`);
      await filePicker(page).setInputFiles((await galleryFiles()).png);
      await expect(page.locator('.a-photo img')).toHaveCount(1);

      await page.goto('/admin/categories');
      const card = page.locator('.a-card', { hasText: name });
      await card.getByRole('button', { name: 'Photos', exact: true }).click();
      const list = page.getByRole('dialog', { name: `Photos in ${name}` });
      await expect(list.getByRole('heading', { level: 3, name })).toBeVisible();
      await scan(page, 'photos of a category');

      await list.getByRole('button', { name: `Edit photo 1 of ${name}` }).click();
      const edit = page.getByRole('dialog', { name: 'Edit photo' });
      await edit.getByLabel('Description').fill('Bride and groom');
      await edit.getByRole('button', { name: 'Save description' }).click();
      await expect(notice(page)).toContainText(/saved|updates/i);
      await edit.getByLabel('Ceremony').selectOption('haldi');
      await edit.getByRole('button', { name: 'Use as category cover' }).click();
      await expect(edit.getByRole('button', { name: 'Remove as category cover' })).toBeVisible();
      await edit.getByRole('button', { name: 'Done' }).click();
      await expect(list.getByText('Cover', { exact: true })).toBeVisible();

      // the same photo, edited from here, carries the change inside its story
      const detail = await api<{ photos: { alt: string; chapter: string | null }[] }>(
        'GET',
        `/stories/${story.id}`,
      );
      expect(detail.photos[0]).toMatchObject({ alt: 'Bride and groom', chapter: 'haldi' });
      const cats = await api<{ categories: { id: string; coverPhotoId: string | null }[] }>(
        'GET',
        '/categories',
      );
      expect(cats.categories.find((c) => c.id === story.categoryId)?.coverPhotoId).toBeTruthy();

      // removing it again
      await list.getByRole('button', { name: `Edit photo 1 of ${name}` }).click();
      await edit.getByRole('button', { name: 'Remove as category cover' }).click();
      await expect(edit.getByRole('button', { name: 'Use as category cover' })).toBeVisible();
    } finally {
      await story.remove();
    }
  });

  test('a category with no photos says so', async ({ page, api }, info) => {
    const name = unique(info, 'Empty');
    const story = await ownStory(api, name);
    try {
      await page.goto('/admin/categories');
      await page
        .locator('.a-card', { hasText: name })
        .getByRole('button', { name: 'Photos', exact: true })
        .click();
      await expect(page.getByText('No photos yet.')).toBeVisible();
    } finally {
      await story.remove();
    }
  });
});
