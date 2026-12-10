/** Small pure helpers for the customer pages. */

/** The first message for each field, in words a customer can act on. */
export function fieldErrors(issues: readonly { path: readonly PropertyKey[]; message: string }[]) {
  const out: Record<string, string> = {};
  for (const i of issues)
    out[String(i.path[0])] ??= i.message === 'required' ? 'Please fill this in' : i.message;
  return out;
}

/** The refund policy as sentences, longest notice first. */
export function policyLines(tiers: { minDays: number; pct: number }[]): string[] {
  const sorted = [...tiers].sort((a, b) => b.minDays - a.minDays);
  return sorted.map((t, i) => {
    const when =
      t.minDays > 0
        ? `${t.minDays} days or more before the first day`
        : sorted[i - 1]
          ? `Less than ${sorted[i - 1]!.minDays} days before`
          : 'Any time';
    return `${when}: ${t.pct}% of what you paid is returned`;
  });
}

/** Where a booking is on its way: 0 requested, 1 payment sent, 2 confirmed. -1 when it is off that path. */
export function progress(status: string): number {
  if (status === 'pending_payment') return 0;
  if (status === 'payment_submitted') return 1;
  if (status === 'confirmed' || status === 'completed') return 2;
  return -1;
}

export const HEADLINE: Record<string, string> = {
  pending_payment: 'Your dates are held',
  payment_submitted: 'We are checking your payment',
  confirmed: 'Your booking is confirmed',
  completed: 'Your booking is complete',
  cancellation_requested: 'Your cancellation request is with us',
  cancelled: 'This booking is cancelled',
  expired: 'The hold on these dates ran out',
};

export const istTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
