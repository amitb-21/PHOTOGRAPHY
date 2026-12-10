import { z } from 'zod';
import { isDay } from '@studio/booking-core';
import { phone } from './bookings';

const text = (max: number) => z.string().trim().max(max).default('');
const needed = (max: number) => z.string().trim().min(1, 'This is needed').max(max);

export const ENQUIRY_STATUSES = ['new', 'contacted', 'converted'] as const;
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];

/** The contact page's form. Only name, phone and what the event is are needed. */
export const enquiryBody = z.object({
  name: needed(80),
  phone,
  email: z
    .union([z.literal(''), z.string().trim().toLowerCase().email('Enter a valid email address').max(200)])
    .default(''),
  eventType: needed(60),
  date: z
    .string()
    .refine((d) => d === '' || isDay(d), 'must be a real YYYY-MM-DD day')
    .default(''),
  venue: text(200),
  budget: text(80),
  message: text(2000),
  turnstileToken: z.string().min(1).max(4096),
});
export type EnquiryBody = z.infer<typeof enquiryBody>;

export const enquiryStatusBody = z.object({ status: z.enum(ENQUIRY_STATUSES) });
