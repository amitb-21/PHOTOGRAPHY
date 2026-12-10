import { policyLines } from './words';

/** The refund policy, shown before booking and on the booking page. */
export function Policy({ tiers }: { tiers: { minDays: number; pct: number }[] }) {
  if (!tiers.length) return null;
  return (
    <details className="bk-policy">
      <summary>If you cancel</summary>
      <ul>
        {policyLines(tiers).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </details>
  );
}
