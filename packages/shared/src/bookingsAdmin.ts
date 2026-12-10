import { z } from 'zod';
import { isDay } from '@studio/booking-core';
import { customerInput } from './bookings';
import { estimateBody } from './catalog';
import { PAYMENT_METHODS } from './payments';
import { id } from './schemas';

/** Owner-side booking requests (docs/API.md → Admin bookings). Money is integer paise. */
const reason = z.string().trim().min(3, 'Say why (at least 3 characters)').max(300);
const paise = z.number().int().min(1).max(1_000_000_000_00);

export const rejectPaymentBody = z.object({ reason });
export const cashPaymentBody = z.object({
  amount: paise,
  paidOn: z.string().refine(isDay, 'must be a real YYYY-MM-DD day'),
  note: z.string().trim().max(200).default(''),
});

export const adjustmentBody = z.object({
  adjustment: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('discount_percent'), value: z.number().int().min(1).max(100) }),
    z.object({ kind: z.literal('discount_fixed'), amount: paise }),
    z.object({ kind: z.literal('extra'), amount: paise, label: z.string().trim().min(1).max(80) }),
    z.object({ kind: z.literal('set_total'), amount: paise }),
  ]),
  reason,
});
export type AdjustmentBody = z.infer<typeof adjustmentBody>;

export const advanceBody = z.object({
  mode: z.enum(['percent', 'fixed']),
  value: z.number().int().min(1).max(1_000_000_000_00),
  reason,
});

/** The owner makes a booking: from a quote request, or from scratch (a phone enquiry). */
export const adminCreateBookingBody = estimateBody.extend({
  customer: customerInput,
  method: z.enum(PAYMENT_METHODS),
  quoteRequestId: id.optional(),
  /** The agreed total, when it differs from the price list. */
  customTotal: paise.optional(),
  /** The advance to ask for, when it differs from the usual one. */
  advance: z
    .object({ mode: z.enum(['percent', 'fixed']), value: z.number().int().min(1).max(1_000_000_000_00) })
    .optional(),
  notes: z.string().trim().max(500).default(''),
});
export type AdminCreateBookingBody = z.infer<typeof adminCreateBookingBody>;

/** The owner approves a cancellation (or cancels directly). `refundAmount` defaults to the suggestion; 0 means no refund. */
export const cancelApproveBody = z.object({
  refundAmount: z.number().int().min(0).max(1_000_000_000_00).optional(),
  reason: z.string().trim().max(300).default(''),
});
export const refundPaidBody = z.object({
  method: z.enum(PAYMENT_METHODS),
  utr: z.string().trim().max(40).default(''),
  paidOn: z.string().refine(isDay, 'must be a real YYYY-MM-DD day'),
  note: z.string().trim().max(200).default(''),
});

/** Which team shoots a booked day; null takes the team off. */
export const teamAssignBody = z.object({ teamId: z.string().min(1).max(64).nullable() });

/** The owner moves a booking: as many new dates as it has now; optionally answering a customer's request. */
export const adminRescheduleBody = z.object({
  days: z
    .array(z.object({ date: z.string().refine(isDay, 'must be a real YYYY-MM-DD day') }))
    .min(1)
    .max(10),
  reason: z.string().trim().max(300).default(''),
  requestId: z.string().min(1).max(64).optional(),
});
