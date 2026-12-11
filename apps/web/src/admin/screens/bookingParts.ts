import { formatDay } from '@studio/booking-core';

// ---------------------------------------------------------------- shapes of the admin API (docs/API.md → Admin bookings)
export type QueueItem = {
  paymentId: string;
  bookingId: string;
  code: string;
  customerName: string;
  customerPhone: string;
  method: string;
  kind: 'advance' | 'balance';
  amount: number;
  utr: string | null;
  hasScreenshot: boolean;
  submittedAt: string;
  waitedMinutes: number;
  stale: boolean;
};

export type BookingRow = {
  id: string;
  code: string;
  status: string;
  source: string;
  packageName: string;
  customerName: string;
  customerPhone: string;
  firstDate: string | null;
  total: number;
  paid: number;
  paymentStatus: 'unpaid' | 'partly_paid' | 'advance_paid' | 'fully_paid';
  createdAt: string;
};

export type Detail = {
  id: string;
  code: string;
  status: string;
  source: string;
  packageName: string;
  customer: { name: string; phone: string; email: string };
  days: {
    id: string;
    date: string;
    hours: number;
    state: string;
    teamId: string | null;
    teamName: string | null;
    teams: { id: string; name: string; busy: boolean }[];
  }[];
  lines: { key: string; label: string; detail: string; amount: number }[];
  quoteTotal: number;
  total: number;
  adjustment: number;
  extraPhotos: number;
  advanceDue: number;
  advance: { mode: 'percent' | 'fixed'; value: number };
  paid: number;
  paymentStatus: 'unpaid' | 'partly_paid' | 'advance_paid' | 'fully_paid';
  next: { kind: 'advance' | 'balance' | 'none'; amount: number };
  method: string | null;
  holdExpiresAt: string | null;
  holdOver: boolean;
  notes: string | null;
  quoteRequestId: string | null;
  createdAt: string;
  allowedEvents: string[];
  payments: {
    id: string;
    method: string;
    kind: string;
    amount: number;
    utr: string | null;
    status: 'submitted' | 'verified' | 'rejected';
    paidOn: string | null;
    note: string | null;
    hasScreenshot: boolean;
    rejectedReason: string | null;
    verifiedAt: string | null;
    createdAt: string;
    receiptNumber: string | null;
    waitedMinutes: number | null;
  }[];
  cancellation: { reason: string | null; requestedAt: string | null; suggestion: RefundSuggestion } | null;
  refunds: {
    id: string;
    number: string | null;
    amount: number;
    status: 'pending' | 'refunded';
    method: string | null;
  }[];
  reschedules: { id: string; note: string; status: string; days: { date: string; label: string }[] }[];
  changes: {
    id: string;
    kind: 'price' | 'advance' | 'dates';
    reason: string;
    createdAt: string;
    adminEmail: string | null;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
  }[];
};

export type RefundSuggestion = {
  days: number;
  pct: number;
  amount: number;
  paid: number;
  refundable: number;
  firstEventDay: string | null;
};
export type RefundRow = {
  id: string;
  number: string | null;
  suggestedAmount: number;
  amount: number;
  method: string | null;
  utr: string | null;
  status: 'pending' | 'refunded';
  refundedAt: string | null;
  bookingId: string;
  code: string;
  customerName: string;
};
export type CancelItem = {
  id: string;
  code: string;
  customerName: string;
  customerPhone: string;
  cancelReason: string | null;
  cancelRequestedAt: string | null;
  firstDate: string | null;
  suggestion: RefundSuggestion;
};
export type RescheduleItem = {
  id: string;
  note: string;
  status: string;
  createdAt: string;
  bookingId: string;
  code: string;
  customerName: string;
  customerPhone: string;
  firstDate: string | null;
  days: { date: string; label: string }[];
};

export type QuoteRequest = {
  id: string;
  name: string;
  phone: string;
  email: string;
  eventType: string;
  dates: string[];
  location: string;
  notes: string;
  status: 'new' | 'booked' | 'declined';
  bookingId: string | null;
  createdAt: string;
};

// ---------------------------------------------------------------- words
export const STATUS_LABEL: Record<string, string> = {
  pending_payment: 'Waiting for payment',
  payment_submitted: 'Payment to check',
  confirmed: 'Confirmed',
  cancellation_requested: 'Cancellation requested',
  cancelled: 'Cancelled',
  expired: 'Expired',
  completed: 'Completed',
};
export const PAYMENT_STATUS_LABEL = {
  unpaid: 'Not paid yet',
  partly_paid: 'Partly paid',
  advance_paid: 'Advance paid',
  fully_paid: 'Paid in full',
} as const;
export const METHOD_LABEL: Record<string, string> = { upi: 'UPI', bank: 'Bank transfer', cash: 'Cash' };

/** "waiting 3 hours", "waiting 1 day 6 hours": how long a payment has been waiting for the owner. */
export function waitedText(minutes: number): string {
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  if (h < 24) return h === 1 ? '1 hour' : `${h} hours`;
  const d = Math.floor(h / 24);
  const rest = h % 24;
  return `${d} ${d === 1 ? 'day' : 'days'}${rest ? ` ${rest} ${rest === 1 ? 'hour' : 'hours'}` : ''}`;
}

export const dayText = (d: string | null) => (d ? formatDay(d) : 'no date');

/** The link the customer opens (the booking page is built in step 3.8). */
export const bookingLink = (code: string) => `${location.origin}/booking/?c=${encodeURIComponent(code)}`;

/** A plain wa.me link: the owner taps it and WhatsApp opens with the message ready. 10-digit Indian numbers get 91. */
export function whatsappLink(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, '');
  const number = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}
