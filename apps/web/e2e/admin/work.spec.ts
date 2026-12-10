import sharp from 'sharp';
import { unique } from '../app';
import { button, expect, filePicker, galleryFiles, link, notice, ownStory, test } from './fixtures';

const SAVED = /The site updates in about (2|7) minutes\./;

test.describe('the owner’s work', () => {
  test('new story with a new category: upload, arrange, publish, unpublish, delete', async ({
    page,
    api,
  }, info) => {
    const title = unique(info, 'Story');
    const category = unique(info, 'Cat');
    await page.goto('/admin/stories');
    await link(page, 'New story').click();
    await page.getByLabel('Title').fill(title);
    await page.getByRole('combobox', { name: 'Category' }).selectOption('new');
    await page.getByLabel('New category name').fill(category);
    await button(page, 'Add').click();
    await expect(page.locator('option:checked')).toHaveText(category);
    await page.getByLabel('Venue or city').fill('Puri');
    await page.reload(); // a trip to another app that reloads the tab
    await expect(page.getByLabel('Venue or city')).toHaveValue('Puri');
    await button(page, 'Save and add photos').click();
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    const address = page.url();

    await button(page, 'Publish').click();
    await expect(notice(page)).toHaveText('Add at least one photo, then publish.');

    const files = await galleryFiles();
    await page.getByLabel('Write the studio name on new photos').check();
    const storyReads: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'GET' && /\/api\/admin\/stories\/[^/?]+$/.test(r.url())) storyReads.push(r.url());
    });
    await filePicker(page).setInputFiles([files.jpeg, files.png, files.webp, files.brokenHeic, files.text]);
    await expect(page.getByText('3 added, 2 not added.')).toBeVisible({ timeout: 45_000 });
    await expect(page.locator('li', { hasText: files.brokenHeic.name })).toContainText(
      "This photo format isn't supported on this browser; export as JPEG",
    );
    await expect(page.locator('li', { hasText: files.text.name })).toContainText(
      'Only JPEG, PNG, WebP and HEIC',
    );
    await expect(page.locator('.a-photo img')).toHaveCount(3);
    await expect(notice(page)).toHaveText(/Saved as a draft/);
    expect(storyReads).toHaveLength(1); // once for the whole batch, not once per photo

    // stored as WebP, upright, with the camera's data gone
    // a picture has no address until the media location has loaded: wait for all three first
    await expect(page.locator('.a-photo img[src]')).toHaveCount(3);
    const ids = () =>
      page
        .locator('.a-photo img')
        .evaluateAll((els) =>
          els.map((e) => /photos\/(.{21})-/.exec(e.getAttribute('src') ?? '')?.[1] ?? ''),
        );
    const stored = await (await page.request.get(`/media/photos/${(await ids())[0]}-2048.webp`)).body();
    const meta = await sharp(stored).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 1365, 2048]);
    expect(meta.exif).toBeUndefined();
    expect(stored.includes('SecretCam')).toBe(false);

    await button(page, 'Publish').click();
    await expect(notice(page)).toHaveText(SAVED);
    await expect(page.getByText('Visitors can see this story.')).toBeVisible();

    // arrange with buttons, then with the keyboard on the drag handle
    const first = await ids();
    await button(page, 'Options for photo 1').click();
    await button(page, 'Move later').click();
    await expect(page.getByRole('heading', { name: 'Photo 2 of 3' })).toBeVisible();
    await button(page, 'Use as cover').click();
    await expect(page.locator('.a-photo').nth(1).locator('.a-photo__cover')).toBeVisible();
    await expect.poll(ids).toEqual([first[1], first[0], first[2]]);

    await page.getByRole('button', { name: 'Drag photo 1 to reorder' }).focus();
    await page.keyboard.press('Space');
    await expect(page.locator('.a-photo.is-dragging')).toHaveCount(1);
    // the keyboard sensor is ready once it has announced the starting position
    await expect(page.getByRole('status').filter({ hasText: 'Now at position 1 of 3.' })).toHaveCount(1);
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('status').filter({ hasText: 'Now at position 2 of 3.' })).toHaveCount(1);
    await page.keyboard.press('Space');
    await expect.poll(ids).toEqual(first);
    await page.reload();
    await expect.poll(ids).toEqual(first); // the order was saved

    await button(page, 'Options for photo 3').click();
    await page.getByLabel('Description').fill('Bride laughing');
    await button(page, 'Save description').click();
    await expect(page.getByRole('img', { name: 'Bride laughing' })).toBeVisible();
    await button(page, 'Options for photo 3').click();
    await button(page, 'Delete photo').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete photo' }).click();
    await expect(page.locator('.a-photo img')).toHaveCount(2);

    await button(page, 'Unpublish').click();
    await expect(page.getByText('Only you can see this story.')).toBeVisible();
    await page.goto(address);
    await button(page, 'Delete this story').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete story' }).click();
    await expect(page.getByRole('heading', { name: 'Stories' })).toBeVisible();
    await expect(page.getByText(title)).toHaveCount(0);

    const { categories } = await api<{ categories: { id: string; name: string }[] }>('GET', '/categories');
    await api('DELETE', `/categories/${categories.find((c) => c.name === category)!.id}`);
  });

  test('cancel a batch, then retry after a dropped connection', async ({ page, api }, info) => {
    const story = await ownStory(api, unique(info, 'Cancel'));
    const files = await galleryFiles();
    try {
      await page.goto(`/admin/stories/${story.id}`);
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      await page.route('**/api/admin/uploads/**', async (route) => {
        await held;
        await route.continue().catch(() => {});
      });
      await filePicker(page).setInputFiles([files.png, files.webp]);
      await expect(page.getByText('Adding photos: 0 of 2 done.')).toBeVisible();
      await expect(link(page, 'Uploading photos: 0 of 2 done')).toBeVisible();
      await button(page, 'Cancel all').click();
      await expect(page.getByText('0 added.')).toBeVisible();
      release();
      await page.unroute('**/api/admin/uploads/**');

      await page.route('**/api/admin/uploads/**', (route) => route.abort());
      await filePicker(page).setInputFiles(files.webp);
      await expect(page.locator('.a-progress .a-error')).toHaveText(
        'No connection. Check your internet and try again',
      );
      await page.unroute('**/api/admin/uploads/**');
      await button(page, `Try ${files.webp.name} again`).click();
      await expect(page.locator('.a-photo img')).toHaveCount(1);
      await page.reload();
      await expect(page.locator('.a-photo img')).toHaveCount(1); // the cancelled ones were never added
    } finally {
      await story.remove();
    }
  });

  test('categories: add, rename, hide, move, delete', async ({ page, api }, info) => {
    void api;
    const name = unique(info, 'Kind');
    await page.goto('/admin/categories');
    await page.getByLabel('New category').fill(name);
    await button(page, 'Add category').click();
    const row = page.locator('.a-card', { hasText: name });
    await expect(row).toBeVisible();
    await button(page, `Move ${name} up`).click();
    await expect(notice(page)).toHaveText(SAVED);
    await row.locator('.a-item').click();
    await page.getByRole('dialog').getByLabel('Name').fill(`${name} renamed`);
    await page.getByLabel('Show on the site').uncheck();
    await button(page, 'Save').click();
    const renamed = page.locator('.a-card', { hasText: `${name} renamed` });
    await expect(renamed).toContainText('Hidden');
    await renamed.locator('.a-item').click();
    await button(page, 'Delete category').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete category' }).click();
    await expect(renamed).toHaveCount(0);
  });

  test('films: a wrong link is explained, a YouTube link is added and removed', async ({
    page,
    api,
  }, info) => {
    void api;
    const title = unique(info, 'Film');
    await page.goto('/admin/films');
    await button(page, 'Add a film').click();
    await page.getByLabel('Link').fill('https://example.com/video');
    await page.getByLabel('Title').fill(title);
    await button(page, 'Save').click();
    await expect(page.getByText('Paste a YouTube or Vimeo link')).toBeVisible();
    await page.getByLabel('Link').fill('https://youtu.be/aqz-KE-bpKQ');
    await expect(page.getByText('Paste a YouTube or Vimeo link')).toHaveCount(0);
    await button(page, 'Save').click();
    const row = page.locator('.a-card', { hasText: title });
    await row.locator('.a-item').click();
    await button(page, 'Delete film').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete film' }).click();
    await expect(row).toHaveCount(0);
  });

  test('testimonials: add and delete', async ({ page, api }, info) => {
    void api;
    const name = unique(info, 'Client');
    await page.goto('/admin/testimonials');
    await button(page, 'Add a testimonial').click();
    await button(page, 'Save').click();
    await expect(page.getByText("Add the client's name")).toBeVisible();
    await page.getByLabel("Client's name").fill(name);
    await page.getByLabel('What they said').fill('Placeholder words.');
    await button(page, 'Save').click();
    const row = page.locator('.a-card', { hasText: name });
    await row.locator('.a-item').click();
    await button(page, 'Delete testimonial').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete testimonial' }).click();
    await expect(row).toHaveCount(0);
  });

  test('studio details: mistakes are pointed out, the number is tidied, the about photo changes', async ({
    page,
    api,
  }) => {
    const before = await api<Record<string, string | null>>('GET', '/settings');
    await page.goto('/admin/settings');
    await page.getByLabel('Phone number').fill('abc');
    await button(page, 'Save details').click();
    await expect(page.getByText('Check this number')).toBeVisible();
    await expect(page.getByLabel('Phone number')).toBeFocused();
    await page.getByLabel('Phone number').fill(before.phone!);
    await page.getByLabel('WhatsApp number').fill('+91 90000 00000');
    await button(page, 'Save details').click();
    await expect(page.getByLabel('WhatsApp number')).toHaveValue('919000000000');
    await expect(notice(page)).toHaveText(SAVED);

    const photo = page.getByRole('img', { name: 'Now on the about page' });
    const old = await photo.getAttribute('src');
    await filePicker(page).setInputFiles((await galleryFiles()).png);
    await expect(photo).not.toHaveAttribute('src', old!);
  });
});

test.describe('keeping the screen on', () => {
  /** A stand-in for navigator.wakeLock that records what the admin does with it. */
  const fakeWakeLock = (supported: boolean) => {
    const log = { requests: 0, released: 0, current: null as null | { release(): Promise<void> } };
    Object.assign(window, { __wake: log });
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: supported
        ? {
            request: async () => {
              log.requests++;
              let onRelease = () => {};
              let released = false;
              log.current = {
                release: async () => {
                  if (released) return;
                  released = true;
                  log.released++;
                  onRelease();
                },
              };
              return Object.assign(log.current, {
                addEventListener: (_: string, cb: () => void) => (onRelease = cb),
              });
            },
          }
        : undefined,
    });
  };
  type Log = { requests: number; released: number; current: { release(): Promise<void> } };

  test('held while uploading, taken again after leaving the page, released at the end', async ({
    page,
    api,
  }, info) => {
    const story = await ownStory(api, unique(info, 'Wake'));
    const files = await galleryFiles();
    const wake = () =>
      page.evaluate(() => {
        const { requests, released } = (window as unknown as { __wake: Log }).__wake;
        return { requests, released };
      });
    try {
      await page.addInitScript(fakeWakeLock, true);
      await page.goto(`/admin/stories/${story.id}`);
      let release!: () => void;
      let held = new Promise<void>((r) => (release = r));
      await page.route('**/api/admin/uploads/**', async (route) => {
        await held;
        await route.continue().catch(() => {});
      });
      await filePicker(page).setInputFiles(files.png);
      await expect.poll(wake).toEqual({ requests: 1, released: 0 });
      await expect(page.getByText('Keep this screen on until uploads finish')).toHaveCount(0);

      // the owner switches apps (the browser drops the lock) and comes back
      await page.evaluate(async () => {
        const show = (state: string) => {
          Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
          document.dispatchEvent(new Event('visibilitychange'));
        };
        show('hidden');
        await (window as unknown as { __wake: Log }).__wake.current.release();
        show('visible');
      });
      await expect.poll(wake).toEqual({ requests: 2, released: 1 });

      release();
      await expect(page.locator('.a-photo img')).toHaveCount(1);
      await expect.poll(wake).toEqual({ requests: 2, released: 2 }); // finished

      held = new Promise<void>((r) => (release = r));
      await filePicker(page).setInputFiles(files.webp);
      await expect.poll(wake).toEqual({ requests: 3, released: 2 });
      await button(page, 'Cancel all').click();
      await expect.poll(wake).toEqual({ requests: 3, released: 3 }); // cancelled
      release();
    } finally {
      await story.remove();
    }
  });

  test('where the browser cannot, the owner is asked to', async ({ page, api }, info) => {
    const story = await ownStory(api, unique(info, 'NoWake'));
    try {
      await page.addInitScript(fakeWakeLock, false);
      await page.goto(`/admin/stories/${story.id}`);
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      await page.route('**/api/admin/uploads/**', async (route) => {
        await held;
        await route.continue().catch(() => {});
      });
      await filePicker(page).setInputFiles((await galleryFiles()).png);
      await expect(page.getByText('Keep this screen on until uploads finish.')).toBeVisible();
      release();
      await expect(page.locator('.a-photo img')).toHaveCount(1);
      await expect(page.getByText('Keep this screen on until uploads finish.')).toHaveCount(0);
    } finally {
      await story.remove();
    }
  });
});
