/** Small pure helpers for the dashboard: months (YYYY-MM) and the money chart's scale. */
export const addMonths = (month: string, n: number): string => {
  const total = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
};

export const monthName = (month: string, style: 'long' | 'short' = 'long'): string =>
  new Intl.DateTimeFormat('en-IN', { month: style, year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00Z`),
  );

/** The top of the chart: the next round number (1, 2, 2.5 or 5 times a power of ten) at or above the largest value. */
export function niceMax(values: number[]): number {
  const max = Math.max(0, ...values);
  if (max === 0) return 1;
  const unit = 10 ** Math.floor(Math.log10(max));
  return unit * [1, 2, 2.5, 5, 10].find((s) => s * unit >= max)!;
}

/** Rupees in short form for axis labels: 150000_00 paise → "₹1.5L". */
export const shortINR = (paise: number): string =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    notation: 'compact',
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(paise / 100);
