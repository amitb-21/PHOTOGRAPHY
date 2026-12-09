import { formatINR } from '@studio/booking-core';

/**
 * The page was built with the prices of that moment. A minute later the owner may have changed one, so after load
 * every price on the page is replaced with the live one (SPEC §3, rule 1). If the fetch fails the built price stays.
 */
interface Prices {
  packages: { id: string; basePrice: number; extraDayPrice: number; extraHourPrice: number }[];
  addons: { id: string; unitPrice: number }[];
}

const money = (n: number) => formatINR(n);

export async function livePrices() {
  const targets = document.querySelectorAll<HTMLElement>('[data-price]');
  if (!targets.length) return;
  try {
    const res = await fetch('/api/prices', { cache: 'no-store' });
    if (!res.ok) return;
    const live = (await res.json()) as Prices;
    const pick = new Map<string, number>();
    for (const p of live.packages) {
      pick.set(`package:${p.id}:base`, p.basePrice);
      pick.set(`package:${p.id}:day`, p.extraDayPrice);
      pick.set(`package:${p.id}:hour`, p.extraHourPrice);
    }
    for (const a of live.addons) pick.set(`addon:${a.id}`, a.unitPrice);
    targets.forEach((el) => {
      const v = pick.get(el.dataset.price ?? '');
      if (v === undefined) return;
      el.textContent = money(v);
      el.dataset.live = 'true';
    });
    document.documentElement.dataset.pricesLive = 'true';
  } catch {
    /* keep the built prices */
  }
}
