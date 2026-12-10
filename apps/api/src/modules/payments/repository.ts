import type { RefundTier } from '@studio/booking-core';
import { parseRefundTiers } from '@studio/booking-core';
import type { PaymentMethodId, PaymentSettingsInput } from '@studio/shared';

/** All SQL for the payment and booking settings (columns of the one `settings` row). */
export interface PaymentSettings extends PaymentSettingsInput {
  receiptFy: string | null;
  nextReceiptNo: number;
  refundFy: string | null;
  nextRefundNo: number;
  studioName: string;
}

interface Row {
  enabledMethods: string;
  upiId: string;
  upiName: string;
  bankAccountName: string;
  bankAccountNo: string;
  ifsc: string;
  bankName: string;
  holdHours: string;
  refundPolicy: string;
  bookingPrefix: string;
  receiptPrefix: string;
  refundPrefix: string;
  receiptFy: string | null;
  nextReceiptNo: number;
  refundFy: string | null;
  nextRefundNo: number;
  gstin: string;
  gstRateBp: number;
  gstInclusive: number;
  studioName: string;
}

const DEFAULT_HOLDS = { upi: 24, bank: 48, cash: 48, admin: 48 };

function parseMethods(json: string): PaymentMethodId[] {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v)
      ? (v.filter((m) => m === 'upi' || m === 'bank' || m === 'cash') as PaymentMethodId[])
      : [];
  } catch {
    return [];
  }
}
function parseHolds(json: string) {
  try {
    return { ...DEFAULT_HOLDS, ...(JSON.parse(json) as object) };
  } catch {
    return DEFAULT_HOLDS;
  }
}

export function createPaymentSettingsRepository(db: D1Database) {
  return {
    async settings(): Promise<PaymentSettings> {
      const r = (await db
        .prepare(
          `SELECT enabled_methods AS enabledMethods, upi_id AS upiId, upi_name AS upiName,
                  bank_account_name AS bankAccountName, bank_account_no AS bankAccountNo, ifsc, bank_name AS bankName,
                  hold_hours AS holdHours, refund_policy AS refundPolicy, booking_prefix AS bookingPrefix,
                  receipt_prefix AS receiptPrefix, refund_prefix AS refundPrefix, receipt_fy AS receiptFy,
                  next_receipt_no AS nextReceiptNo, refund_fy AS refundFy, next_refund_no AS nextRefundNo,
                  gstin, gst_rate_bp AS gstRateBp, gst_inclusive AS gstInclusive, studio_name AS studioName
             FROM settings WHERE id = 1`,
        )
        .first<Row>())!;
      return {
        enabledMethods: parseMethods(r.enabledMethods),
        upiId: r.upiId,
        upiName: r.upiName,
        bankAccountName: r.bankAccountName,
        bankAccountNo: r.bankAccountNo,
        ifsc: r.ifsc,
        bankName: r.bankName,
        holdHours: parseHolds(r.holdHours),
        refundPolicy: parseRefundTiers(r.refundPolicy) as RefundTier[],
        bookingPrefix: r.bookingPrefix,
        receiptPrefix: r.receiptPrefix,
        refundPrefix: r.refundPrefix,
        receiptFy: r.receiptFy,
        nextReceiptNo: r.nextReceiptNo,
        refundFy: r.refundFy,
        nextRefundNo: r.nextRefundNo,
        gstin: r.gstin,
        gstRateBp: r.gstRateBp,
        gstInclusive: r.gstInclusive === 1,
        studioName: r.studioName,
      };
    },
    /** The studio's details as printed on a receipt. */
    async studio() {
      return (await db
        .prepare('SELECT studio_name AS name, address, phone, email FROM settings WHERE id = 1')
        .first<{ name: string; address: string; phone: string; email: string }>())!;
    },
    async save(s: PaymentSettingsInput) {
      await db
        .prepare(
          `UPDATE settings SET enabled_methods = ?, upi_id = ?, upi_name = ?, bank_account_name = ?, bank_account_no = ?,
             ifsc = ?, bank_name = ?, hold_hours = ?, refund_policy = ?, booking_prefix = ?, receipt_prefix = ?,
             refund_prefix = ?, gstin = ?, gst_rate_bp = ?, gst_inclusive = ? WHERE id = 1`,
        )
        .bind(
          JSON.stringify(s.enabledMethods),
          s.upiId,
          s.upiName,
          s.bankAccountName,
          s.bankAccountNo,
          s.ifsc,
          s.bankName,
          JSON.stringify(s.holdHours),
          JSON.stringify(s.refundPolicy),
          s.bookingPrefix,
          s.receiptPrefix,
          s.refundPrefix,
          s.gstin,
          s.gstRateBp,
          s.gstInclusive ? 1 : 0,
        )
        .run();
    },
  };
}
export type PaymentSettingsRepository = ReturnType<typeof createPaymentSettingsRepository>;
