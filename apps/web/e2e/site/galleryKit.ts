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
  const slots = names.length
    ? await api<{ items: { id: string }[] }>('POST', `/galleries/${id}/slots`, { paths: names })
    : { items: [] };
  const picture = (width: number, height: number, i: number) =>
    sharp({ create: { width, height, channels: 3, background: ['#7a3355', '#2d5a7a', '#7a6a2d'][i % 3]! } })
      .webp()
      .toBuffer();
  for (const [i, slot] of slots.items.entries()) {
    for (const [kind, w, h] of [
      ['preview', 1200, 800],
      ['thumb?width=1200&height=800', 400, 267],
    ] as const) {
      const res = await page.request.put(`/api/admin/galleries/${id}/photos/${slot.id}/${kind}`, {
        data: await picture(w, h, i),
        headers: { Origin: baseURL, 'Content-Type': 'image/webp' },
      });
      expect(res.ok(), await res.text()).toBe(true);
    }
  }
  // the customer is someone else: no owner session
  await page.context().clearCookies();
  return id;
}
