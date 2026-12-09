import { z } from 'zod';
import { isDay, normalizePhone } from '@studio/booking-core';
import { estimateBody } from './catalog';
import { PAYMENT_METHODS } from './payments';

/** Request shapes for bookings and quote requests (docs/API.md → Bookings). Money is integer paise. */
const text = (max: number) => z.string().trim().max(max);
const required = (max: number) => z.string().trim().min(1, 'required').max(max);

export const phone = z
  .string()
  .max(30)
  .transform((v, ctx) => {
    const n = normalizePhone(v);
    if (!n) ctx.addIssue({ code: 'custom', message: 'Enter a phone number, for example 98765 43210' });
    return n ?? '';
  });
export const customerInput = z.object({
  name: required(80),
  phone,
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(200),
});
export type CustomerInput = z.infer<typeof customerInput>;

/** What /book sends. The estimate fields are the same as /api/estimate; the rest says who and how. */
export const createBookingBody = estimateBody.extend({
  customer: customerInput,
  method: z.enum(PAYMENT_METHODS),
  /** The price the customer was shown; any difference answers 409 BOOKINGS_PRICE_CHANGED. */
  priceVersion: z.number().int().min(0),
  expectedTotal: z.number().int().min(0),
  turnstileToken: z.string().min(1).max(4096),
});
export type CreateBookingBody = z.infer<typeof createBookingBody>;

/** "I paid": the amount is never sent; the server fixes it. */
export const submitPaymentBody = z.object({
  utr: z.string().trim().max(40),
  method: z.enum(PAYMENT_METHODS).optional(),
});
export type SubmitPaymentBody = z.infer<typeof submitPaymentBody>;

/** "Request a custom quote": no dates are held and nothing is paid. */
export const quoteRequestBody = z.object({
  name: required(80),
  phone,
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(200),
  eventType: required(60),
  dates: z.array(z.string().refine(isDay, 'must be a real YYYY-MM-DD day')).max(10).default([]),
  location: text(200).default(''),
  notes: text(2000).default(''),
  turnstileToken: z.string().min(1).max(4096),
});
export type QuoteRequestBody = z.infer<typeof quoteRequestBody>;
