import { expect, test as base, type Page } from '@playwright/test';
import sharp from 'sharp';
import { signIn, uniqueIp } from '../app';

const solid = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 3, background } });

/** Small real image files, as a phone gallery would hand them over, plus two the admin must refuse. */
export async function galleryFiles() {
  const jpeg = await solid(2400, 1600, '#7a3355')
    .withExif({ IFD0: { Make: 'SecretCam' } })
    .withMetadata({ orientation: 6 }) // taken with the phone upright
    .jpeg()
    .toBuffer();
  return {
    jpeg: { name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: jpeg },
    png: {
      name: 'shot.png',
      mimeType: 'image/png',
      buffer: await solid(1200, 900, '#2d5a7a').png().toBuffer(),
    },
    webp: {
      name: 'web.webp',
      mimeType: 'image/webp',
      buffer: await solid(900, 600, '#7a6a2d').webp().toBuffer(),
    },
    brokenHeic: {
      name: 'IMG_0002.HEIC',
      mimeType: 'image/heic',
      buffer: Buffer.from('not really a heic file'),
    },
    text: { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') },
  };
}

type Api = <T = unknown>(method: string, path: string, data?: unknown) => Promise<T>;

export const test = base.extend<{ api: Api; phone: void }>({
  // The owner's phone is 390 px wide; desktop projects keep their own size.
  phone: [
    async ({ page, isMobile }, use) => {
      if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
      await use();
    },
    { auto: true },
  ],
  /** Signed-in admin API calls, for setting up and cleaning up test data. */
  api: async ({ page, baseURL }, use) => {
    await signIn(page, baseURL!);
    await use(async <T>(method: string, path: string, data?: unknown) => {
      const res = await page.request.fetch(`/api/admin${path}`, {
        method,
        data,
        headers: { Origin: baseURL! },
      });
      expect(res.ok(), `${method} ${path}: ${await res.text()}`).toBe(true);
      return (await res.json()) as T;
    });
  },
});

export { expect };

export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
export const notice = (page: Page) => page.locator('.a-notice span');
export const filePicker = (page: Page) => page.locator('input[type=file]');

/** A category and a draft story of this test's own; `remove` takes both away again. */
export async function ownStory(api: Api, name: string) {
  const category = await api<{ id: string }>('POST', '/categories', { name });
  const story = await api<{ id: string; slug: string }>('POST', '/stories', {
    categoryId: category.id,
    title: name,
  });
  return {
    ...story,
    categoryId: category.id,
    async remove() {
      await api('DELETE', `/stories/${story.id}`);
      await api('DELETE', `/categories/${category.id}`);
    },
  };
}

export async function shop(api: Api, name: string) {
  const category = await api<{ id: string }>('POST', '/categories', { name });
  const tier = await api<{ id: string }>('POST', '/tiers', { name });
  await api('POST', '/teams', { tierId: tier.id, name: 'Team 1' });
  const pkg = await api<{ id: string }>('POST', '/packages', {
    categoryId: category.id,
    tierId: tier.id,
    name,
    basePrice: 100_000_00,
    extraDayPrice: 0,
    extraHourPrice: 0,
    includedHours: 6,
    inclusions: [],
  });
  return pkg.id;
}

/** What a customer's browser does: price, book, say "I paid". Returns the code. */
export async function customerBooks(
  page: Page,
  packageId: string,
  date: string,
  name = 'Meera Nair',
  email = 'meera@example.com',
) {
  const ip = { 'CF-Connecting-IP': uniqueIp() };
  const est = await (
    await page.request.post('/api/estimate', {
      data: { packageId, days: [{ date }], hours: 6, addons: [] },
    })
  ).json();
  const res = await page.request.post('/api/bookings', {
    headers: ip,
    data: {
      packageId,
      days: [{ date }],
      hours: 6,
      addons: [],
      customer: { name, phone: '98765 43210', email },
      method: 'upi',
      priceVersion: est.priceVersion,
      expectedTotal: est.total,
      turnstileToken: 'ok',
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  const { code } = await res.json();
  const utr = String(Math.floor(Math.random() * 1e11)).padStart(11, '1') + '1';
  const pay = await page.request.post(`/api/bookings/${code}/payments`, { headers: ip, data: { utr } });
  expect(pay.status(), await pay.text()).toBe(201);
  return { code: code as string, utr };
}
