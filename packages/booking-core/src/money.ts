/** Money is integer paise everywhere (CLAUDE.md rule 3). Convert/format only at the edges. */

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const inrExact = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export function assertPaise(value: number): number {
  if (!Number.isSafeInteger(value)) throw new RangeError(`Paise must be a safe integer, got ${value}`);
  return value;
}

/** Parse a user-typed rupee amount ("1,85,000", "1850.5", "₹ 99") into paise without float maths. */
export function rupeesToPaise(input: string): number {
  const cleaned = input.replace(/[₹,\s]/g, '');
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!m) throw new RangeError(`Not a rupee amount: "${input}"`);
  const rupees = Number(m[1]);
  const paise = Number((m[2] ?? '').padEnd(2, '0') || '0');
  return assertPaise(rupees * 100 + paise);
}

/** Whole rupees show without decimals; anything with paise shows both digits. */
export function formatINR(paise: number): string {
  assertPaise(paise);
  return paise % 100 === 0 ? inr.format(paise / 100) : inrExact.format(paise / 100);
}

/** pct of an amount, rounded down to whole paise (basis points avoid fractional percentages). */
export function percentOf(paise: number, percent: number): number {
  assertPaise(paise);
  return Math.floor((paise * percent) / 100);
}
