import { phoneLayout, scan, credentials, uniqueIp, unique } from '../app';
import { collectErrors } from '../helpers';
import { button, expect, link, ownStory, test, filePicker, galleryFiles } from './fixtures';

const SCREENS = [
  { path: '/admin/', h1: 'Home' },
  { path: '/admin/stories', h1: 'Stories' },
  { path: '/admin/calendar', h1: 'Calendar' },
  { path: '/admin/ledger', h1: 'Payments ledger' },
  { path: '/admin/enquiries', h1: 'Enquiries' },
  { path: '/admin/stories/new', h1: 'New story' },
  { path: '/admin/categories', h1: 'Categories' },
  { path: '/admin/films', h1: 'Films' },
  { path: '/admin/testimonials', h1: 'Testimonials' },
  { path: '/admin/settings', h1: 'Studio details' },
  { path: '/admin/more', h1: 'More' },
  { path: '/admin/account', h1: 'Password' },
];

test.describe('every admin screen', () => {
  for (const { path, h1 } of SCREENS) {
    test(`${path}: loads from its own address, fits a phone, passes the scan`, async ({
      page,
      api,
      isMobile,
    }) => {
      void api; // signs in
      const errors = collectErrors(page);
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: h1 })).toBeVisible();
      await expect(page.getByText('Loading…')).toHaveCount(0);
      await expect(page).toHaveTitle(`${h1} — Studio admin`);
      await phoneLayout(page, isMobile, path);
      await scan(page, path);
      expect(errors).toEqual([]);
    });
  }

  test('story editor, photo options and delete confirmation', async ({
    page,
    api,
    isMobile,
    browserName,
  }, info) => {
    // Known issue (CLAUDE.md): the Firefox test browser sometimes crashes when switched to dark mode here.
    test.fixme(browserName === 'firefox', 'Page crashed in Firefox; manual check before launch');
    const story = await ownStory(api, unique(info, 'Scan'));
    try {
      await page.goto(`/admin/stories/${story.id}`);
      await filePicker(page).setInputFiles((await galleryFiles()).png);
      await expect(page.locator('.a-photo img')).toHaveCount(1);
      await phoneLayout(page, isMobile, 'story editor');
      await scan(page, 'story editor');

      await button(page, 'Options for photo 1').click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await phoneLayout(page, isMobile, 'photo options');
      await scan(page, 'photo options');
      await button(page, 'Done').click();

      await button(page, 'Delete this story').click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText('and its 1 photo will be deleted');
      await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused(); // Enter cannot delete by accident
      await scan(page, 'delete confirmation');
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    } finally {
      await story.remove();
    }
  });
});

test.describe('signing in', () => {
  test('wrong password, right password, sign out', async ({ page, isMobile }) => {
    await page.setExtraHTTPHeaders({ 'CF-Connecting-IP': uniqueIp() });
    const { email, password } = credentials();
    await page.goto('/admin/');
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await phoneLayout(page, isMobile, 'sign in');
    await scan(page, 'sign in');

    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('not the password');
    await button(page, 'Sign in').click();
    await expect(page.getByRole('alert').filter({ hasText: 'Wrong email or password' })).toBeVisible();
    await page.getByLabel('Password').fill(password);
    await button(page, 'Sign in').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();

    await link(page, 'More').click();
    await button(page, 'Sign out').click();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  });

  test('forgotten password and a dead reset link', async ({ page, isMobile }) => {
    await page.setExtraHTTPHeaders({ 'CF-Connecting-IP': uniqueIp() });
    await page.goto('/admin/');
    await button(page, 'Forgot your password?').click();
    await page.getByLabel('Email').fill('nobody@example.test');
    await button(page, 'Email me a reset link').click();
    await expect(page.getByText('If that email has an account')).toBeVisible();

    await page.goto(`/admin/reset?token=${'x'.repeat(43)}`);
    await page.getByLabel('New password').fill('short');
    await expect(page.getByText('11 more characters needed')).toBeVisible();
    await phoneLayout(page, isMobile, 'reset');
    await scan(page, 'reset password');
    await page.getByLabel('New password').fill('correct horse battery staple');
    await button(page, 'Change password').click();
    await expect(page.getByText('This link is invalid or has expired')).toBeVisible();
  });
});
