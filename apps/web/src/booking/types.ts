/** Shapes of the public booking API (docs/API.md → Bookings). Money is integer paise. */
export interface PaymentOptions {
  methods: string[];
  holdHours: Record<string, number>;
  refundPolicy: { minDays: number; pct: number }[];
}

export interface Created {
  code: string;
  total: number;
  advanceDue: number;
}

export interface Instructions {
  methodId: string;
  title: string;
  lines: { label: string; value: string }[];
  link?: string;
}

export interface BookingView {
  code: string;
  status:
    | 'pending_payment'
    | 'payment_submitted'
    | 'confirmed'
    | 'completed'
    | 'cancellation_requested'
    | 'cancelled'
    | 'expired';
  packageName: string;
  dates: string[];
  hours: number | null;
  lines: { key: string; label: string; detail: string; amount: number }[];
  total: number;
  quoteTotal: number;
  adjustment: number;
  extraPhotos: number;
  advanceDue: number;
  paid: number;
  next: { kind: 'advance' | 'balance' | 'none'; amount: number };
  method: string;
  holdExpiresAt: string | null;
  holdOver: boolean;
  customer: { name: string; phone: string };
  refundPolicy: { minDays: number; pct: number }[];
  payments: {
    id: string;
    method: string;
    kind: string;
    amount: number;
    status: 'submitted' | 'verified' | 'rejected';
    hasScreenshot: boolean;
    rejectedReason: string | null;
    createdAt: string;
  }[];
  instructions: Instructions | null;
  canCancel: boolean;
  cancelBlocked: string | null;
  cancellation: { reason: string | null; requestedAt: string | null } | null;
  refundPreview: { days: number; pct: number; amount: number } | null;
  refunds: { id: string; number: string | null; amount: number; status: 'pending' | 'refunded' }[];
  canReschedule: boolean;
  reschedule: { requestedAt: string; days: { date: string }[] } | null;
}

export interface Studio {
  name: string;
  address: string;
  phone: string;
  email: string;
}

export interface ReceiptDoc {
  paymentId: string;
  number: string;
  type: 'receipt' | 'tax_invoice';
  issuedAt: string;
  studio: Studio;
  gstin: string | null;
  gstRateBp: number | null;
  booking: { code: string; packageName: string; customerName: string };
  lines: { label: string; detail: string; amount: number }[];
  quoteTotal: number;
  total: number;
  adjustment: number;
  /** Absent on receipts issued before photo selection existed. */
  extraPhotos?: number;
  payment: { method: string; kind: string; amount: number; utr: string | null };
  paidToDate: number;
  balance: number;
  taxable: number;
  tax: number;
}

export interface RefundDoc {
  refundId: string;
  number: string;
  amount: number;
  method: string;
  utr: string | null;
  paidOn: string;
  code: string;
  customerName: string;
  packageName: string;
  studio: Studio;
}

export const METHOD_WORDS: Record<string, string> = {
  upi: 'UPI',
  bank: 'Bank transfer',
  cash: 'Cash at the studio',
};
