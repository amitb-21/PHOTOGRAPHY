/** What GET /api/admin/summary answers (docs/API.md). */
export interface Summary {
  month: string;
  events: { bookings: number; days: number };
  bookingValue: number;
  balanceDue: number;
  received: number;
  waiting: { count: number; amount: number };
  refundsOwed: { count: number; amount: number };
  requests: { cancellations: number; reschedules: number; quotes: number; enquiries: number };
  teams: {
    teamId: string | null;
    name: string | null;
    tierName: string | null;
    days: number;
    value: number;
    balance: number;
  }[];
  upcoming: {
    bookingId: string;
    code: string;
    customerName: string;
    packageName: string;
    date: string;
    teamName: string | null;
  }[];
}

/** The number on the Home tab: everything that waits for the owner. */
export const waitingCount = (s: Pick<Summary, 'waiting' | 'refundsOwed' | 'requests'>): number =>
  s.waiting.count +
  s.refundsOwed.count +
  s.requests.cancellations +
  s.requests.reschedules +
  s.requests.quotes +
  s.requests.enquiries;
