// Pure formatting helpers (no DOM access) so they run at build time and in the browser.
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
/** Money is integer paise everywhere; format only at the edge. */
export const formatINR = (paise: number) => inr.format(paise / 100);

/** Event days are YYYY-MM-DD strings (IST calendar days) - never go through toISOString(). */
export function formatDay(day: string) {
  const [y, m, d] = day.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}
