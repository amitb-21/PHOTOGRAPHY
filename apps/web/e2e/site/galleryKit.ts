import { addDays, todayIST } from '@studio/booking-core';
import { expect, type Page, type TestInfo } from '@playwright/test';
import sharp from 'sharp';
import { signIn, unique } from '../app';
import { customerBooks, shop } from '../admin/fixtures';

/** A confirmed booking with a gallery (PIN 246810) holding some small photos, made through the API. */
export async function makeGallery(
  page: Page,
  baseURL: string,
  info: TestInfo,
  options: { photos: number; selectionLimit: number | null; extraPrice: number },
) {
  await signIn(page, baseURL);
  const api = async <T = unknown>(method: string, path: string, data?: unknown) => {
    const res = await page.request.fetch(`/api/admin${path}`, { method, data, headers: { Origin: baseURL } });
    expect(res.ok(), `${method} ${path}: ${await res.text()}`).toBe(true);
    return (await res.json()) as T;
  };
  const packageId = await shop(api, unique(info, 'Gallery'));
  const date = addDays(todayIST(), 40 + Math.floor(Math.random() * 300));
  const { code } = await customerBooks(page, packageId, date, unique(info, 'Couple'));
  const { items } = await api<{ items: { id: string }[] }>('GET', `/bookings?q=${code}`);
  const detail = await api<{ payments: { id: string }[] }>('GET', `/bookings/${items[0]!.id}`);
  await api('POST', `/payments/${detail.payments[0]!.id}/verify`, {});
  const { id } = await api<{ id: string }>('POST', '/galleries', {
    bookingId: items[0]!.id,
    pin: '246810',
    selectionLimit: options.selectionLimit,
    extraPrice: options.extraPrice,
    downloads: true,
  });
  const names = Array.from({ length: options.photos }, (_, i) => `IMG_${i + 1}.webp`);
  const slots: { id: string }[] = [];
  for (let i = 0; i < names.length; i += 100) {
    const batch = await api<{ items: { id: string }[] }>('POST', `/galleries/${id}/slots`, {
      paths: names.slice(i, i + 100),
    });
    slots.push(...batch.items);
  }
  // three pictures, shared by however many photos are asked for
  const picture = (width: number, height: number) =>
    Promise.all(
      ['#7a3355', '#2d5a7a', '#7a6a2d'].map((background) =>
        sharp({ create: { width, height, channels: 3, background } })
          .webp()
          .toBuffer(),
      ),
    );
  const [previews, thumbs] = await Promise.all([picture(1200, 800), picture(400, 267)]);
  const put = async (slot: { id: string }, i: number) => {
    for (const [kind, data] of [
      ['preview', previews[i % 3]!],
      ['thumb?width=1200&height=800', thumbs[i % 3]!],
    ] as const) {
      const res = await page.request.put(`/api/admin/galleries/${id}/photos/${slot.id}/${kind}`, {
        data,
        headers: { Origin: baseURL, 'Content-Type': 'image/webp' },
      });
      expect(res.ok(), await res.text()).toBe(true);
    }
  };
  for (let i = 0; i < slots.length; i += 8)
    await Promise.all(slots.slice(i, i + 8).map((slot, n) => put(slot, i + n)));
  // the customer is someone else: no owner session
  await page.context().clearCookies();
  return id;
}
