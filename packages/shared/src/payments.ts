import { z } from 'zod';
import { isGstin, isValidCodePrefix, isValidPrefix, validateRefundTiers } from '@studio/booking-core';

/** Payment and booking settings (docs/API.md → Settings, DATA_MODEL.md → settings). Money is integer paise. */
export const PAYMENT_METHODS = ['upi', 'bank', 'cash'] as const;
export type PaymentMethodId = (typeof PAYMENT_METHODS)[number];

const text = (max: number) => z.string().trim().max(max);
const hours = z.number().int().min(1, 'at least 1 hour').max(720, 'at most 30 days (720 hours)');

export const paymentSettingsInput = z
  .object({
    enabledMethods: z.array(z.enum(PAYMENT_METHODS)).min(1, 'Keep at least one payment method on'),
    upiId: text(80).refine(
      (v) => v === '' || /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z][a-zA-Z0-9]{1,63}$/.test(v),
      'UPI ID looks like name@bank',
    ),
    upiName: text(60),
    bankAccountName: text(80),
    bankAccountNo: text(18).refine((v) => v === '' || /^\d{9,18}$/.test(v), 'Account number: 9 to 18 digits'),
    ifsc: text(11)
      .transform((v) => v.toUpperCase())
      .refine((v) => v === '' || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), 'IFSC looks like ABCD0123456'),
    bankName: text(80),
    holdHours: z.object({ upi: hours, bank: hours, cash: hours, admin: hours }),
    refundPolicy: z
      .array(z.object({ minDays: z.number().int(), pct: z.number().int() }))
      .max(8)
      .superRefine((tiers, ctx) => {
        const problem = validateRefundTiers(tiers);
        if (problem) ctx.addIssue({ code: 'custom', message: problem });
      }),
    bookingPrefix: text(20)
      .transform((v) => v.toUpperCase())
      .refine(isValidCodePrefix, 'Booking code prefix: 2 to 4 capital letters or digits'),
    receiptPrefix: text(20)
      .transform((v) => v.toUpperCase())
      .refine(isValidPrefix, 'Receipt prefix: 1 to 3 capital letters or digits'),
    refundPrefix: text(20)
      .transform((v) => v.toUpperCase())
      .refine(isValidPrefix, 'Refund note prefix: 1 to 3 capital letters or digits'),
    gstin: text(15)
      .transform((v) => v.toUpperCase())
      .refine((v) => v === '' || isGstin(v), 'GSTIN has 15 characters, for example 21ABCDE1234F1Z5'),
    gstRateBp: z.number().int().min(0).max(2800, 'GST rate: 0 to 28 percent'),
    gstInclusive: z.boolean(),
  })
  .superRefine((s, ctx) => {
    const need = (ok: boolean, path: string, message: string) =>
      ok || ctx.addIssue({ code: 'custom', path: [path], message });
    if (s.enabledMethods.includes('upi')) {
      need(s.upiId !== '', 'upiId', 'Add your UPI ID, or turn UPI off');
      need(s.upiName !== '', 'upiName', 'Add the name shown to payers, or turn UPI off');
    }
    if (s.enabledMethods.includes('bank')) {
      need(
        s.bankAccountName !== '',
        'bankAccountName',
        'Add the account holder name, or turn bank transfer off',
      );
      need(s.bankAccountNo !== '', 'bankAccountNo', 'Add the account number, or turn bank transfer off');
      need(s.ifsc !== '', 'ifsc', 'Add the IFSC, or turn bank transfer off');
      need(s.bankName !== '', 'bankName', 'Add the bank name, or turn bank transfer off');
    }
  });
export type PaymentSettingsInput = z.infer<typeof paymentSettingsInput>;
