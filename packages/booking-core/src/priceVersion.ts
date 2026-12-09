/**
 * Price versions (SPEC §3, CLAUDE.md rule 7). Every price-affecting change bumps the version. A booking
 * carries the version and the total the customer saw; if either no longer matches the live price the
 * booking is refused with `price_changed` so nobody is charged a price they did not see.
 */

export interface Quote {
  priceVersion: number;
  /** Integer paise the customer was shown. */
  expectedTotal: number;
}

export interface LivePrice {
  priceVersion: number;
  /** Integer paise computed from today's prices for the same selection. */
  total: number;
}

export type QuoteCheck = { ok: true } | { ok: false; reason: 'version_changed' | 'total_changed' };

export const nextPriceVersion = (current: number): number => current + 1;

/** The version is checked first: a changed version means prices changed even if the total happens to match. */
export function checkQuote(quote: Quote, live: LivePrice): QuoteCheck {
  if (quote.priceVersion !== live.priceVersion) return { ok: false, reason: 'version_changed' };
  if (quote.expectedTotal !== live.total) return { ok: false, reason: 'total_changed' };
  return { ok: true };
}
