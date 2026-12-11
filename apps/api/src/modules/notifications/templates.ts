/**
 * The words of every email, as plain functions: facts in, { subject, text } out. Plain language, no HTML, no phone
 * numbers (the booking link is the way back in), no secrets. Money arrives as integer paise.
 */
import { formatDay, formatINR } from '@studio/booking-core';

export interface Mail {
  subject: string;
  text: string;
}
export interface BookingFacts {
  code: string;
  studio: string;
  customerName: string;
  packageName: string;
  days: string[];
  total: number;
  advanceDue: number;
  link: string;
}

const dayList = (days: string[]) => days.map(formatDay).join(', ');
const sign = (b: BookingFacts) => `\n\nWith thanks,\n${b.studio}`;
const head = (b: BookingFacts) => `Hello ${b.customerName},\n\n`;
const about = (b: BookingFacts) => `${b.packageName} on ${dayList(b.days)} (booking ${b.code})`;
const istTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

// ---------------------------------------------------------------- to the customer
/** How to pay, as the chosen method words it. The mail does not know which method it is. */
export interface HowToPay {
  title: string;
  lines: { label: string; value: string }[];
}
const howToPay = (h: HowToPay | null) =>
  h ? `\n${h.title}\n${h.lines.map((l) => `${l.label}: ${l.value}`).join('\n')}\n` : '';

export const bookingHeld = (b: BookingFacts, holdUntil: string | null, pay: HowToPay | null): Mail => ({
  subject: `We are holding your dates (${b.code})`,
  text:
    head(b) +
    `Thank you for booking with ${b.studio}. We are holding ${about(b)} for you.\n\n` +
    `Total: ${formatINR(b.total)}\nAdvance to confirm: ${formatINR(b.advanceDue)}\n` +
    (holdUntil ? `Held until: ${istTime(holdUntil)} (India time)\n` : '') +
    howToPay(pay) +
    `\nAfter paying, send us the payment reference on your booking page:\n${b.link}` +
    sign(b),
});

export const paymentRejected = (b: BookingFacts, reason: string): Mail => ({
  subject: `We could not find your payment (${b.code})`,
  text:
    head(b) +
    `We checked the payment you told us about for ${about(b)} and could not find it.\n\nWhat we found: ${reason}\n\n` +
    `Please check and send the payment details again on your booking page:\n${b.link}` +
    sign(b),
});

export const bookingConfirmed = (b: BookingFacts, receiptNumber: string | null): Mail => ({
  subject: `Your booking is confirmed (${b.code})`,
  text:
    head(b) +
    `Good news: your booking is confirmed. ${about(b)}.\n\n` +
    (receiptNumber ? `Receipt number: ${receiptNumber}\n` : '') +
    `You can see your booking and download your receipt here:\n${b.link}` +
    sign(b),
});

export const paymentReceived = (b: BookingFacts, amount: number, receiptNumber: string | null): Mail => ({
  subject: `We received your payment of ${formatINR(amount)} (${b.code})`,
  text:
    head(b) +
    `We received ${formatINR(amount)} for ${about(b)}.\n` +
    (receiptNumber ? `Receipt number: ${receiptNumber}\n` : '') +
    `\nYour booking and receipt:\n${b.link}` +
    sign(b),
});

export const bookingAdjusted = (b: BookingFacts, advanceChanged: boolean): Mail => ({
  subject: `Your booking total has changed (${b.code})`,
  text:
    head(b) +
    `The total for ${about(b)} is now ${formatINR(b.total)}.` +
    (advanceChanged ? ` The advance is now ${formatINR(b.advanceDue)}.` : '') +
    `\n\nSee the details here:\n${b.link}` +
    sign(b),
});

export const advanceChanged = (b: BookingFacts): Mail => ({
  subject: `Your advance amount has changed (${b.code})`,
  text:
    head(b) +
    `The advance for ${about(b)} is now ${formatINR(b.advanceDue)}.\n\nSee the details here:\n${b.link}` +
    sign(b),
});

export const bookingCancelled = (b: BookingFacts, refund: number): Mail => ({
  subject: `Your booking is cancelled (${b.code})`,
  text:
    head(b) +
    `Your booking ${about(b)} is cancelled, and the dates are released.\n\n` +
    (refund > 0
      ? `A refund of ${formatINR(refund)} will be sent to you. We will email you when it has been paid.\n\n`
      : '') +
    `Details: ${b.link}` +
    sign(b),
});

export const cancelDeclined = (b: BookingFacts): Mail => ({
  subject: `Your booking stays as it was (${b.code})`,
  text:
    head(b) +
    `We looked at your request to cancel ${about(b)}. The booking stays as it was. ` +
    `If you would like to talk about it, please reply to this email or call us.\n\n${b.link}` +
    sign(b),
});

export const rescheduled = (b: BookingFacts, from: string[]): Mail => ({
  subject: `Your new dates (${b.code})`,
  text:
    head(b) +
    `We moved your booking. It is now ${about(b)}. It was on ${dayList(from)} before.\n\n` +
    `The price and what you have paid stay as they are. If these dates are not what you expected, ` +
    `please reply to this email or call us.\n\n${b.link}` +
    sign(b),
});

export const balanceReminder = (b: BookingFacts, balance: number, pay: HowToPay | null): Mail => ({
  subject: `Balance for your booking (${b.code})`,
  text:
    head(b) +
    `This is a reminder about ${about(b)}.\n\nBalance to pay: ${formatINR(balance)}\n` +
    howToPay(pay) +
    `\nAfter paying, send us the payment reference on your booking page:\n${b.link}\n\n` +
    `If you have already paid, thank you; please tell us so we can match it.` +
    sign(b),
});

export const rescheduleDeclined = (b: BookingFacts): Mail => ({
  subject: `Your dates stay as they were (${b.code})`,
  text:
    head(b) +
    `We looked at your request for new dates and could not move the booking. It stays: ${about(b)}. ` +
    `If you would like to talk about it, please reply to this email or call us.\n\n${b.link}` +
    sign(b),
});

export const refundPaid = (
  b: BookingFacts,
  amount: number,
  noteNumber: string | null,
  utr: string | null,
): Mail => ({
  subject: `Your refund of ${formatINR(amount)} has been sent (${b.code})`,
  text:
    head(b) +
    `We have sent your refund of ${formatINR(amount)} for ${about(b)}.\n` +
    (noteNumber ? `Refund note: ${noteNumber}\n` : '') +
    (utr ? `Reference: ${utr}\n` : '') +
    `\nYour refund note can be downloaded here:\n${b.link}` +
    sign(b),
});

// ---------------------------------------------------------------- to the owner
export const ownerNewBooking = (b: BookingFacts, adminLink: string, madeByOwner: boolean): Mail => ({
  subject: `${madeByOwner ? 'Booking made' : 'New booking'}: ${b.customerName}, ${dayList(b.days)}`,
  text: `${b.customerName} · ${about(b)}\nTotal ${formatINR(b.total)}, advance ${formatINR(b.advanceDue)}.\n\nOpen it: ${adminLink}`,
});
export const ownerQuoteRequest = (
  q: { name: string; eventType: string; location: string },
  adminLink: string,
): Mail => ({
  subject: `New quote request: ${q.name}, ${q.eventType}`,
  text: `${q.name} asked for a custom quote for ${q.eventType}${q.location ? ` in ${q.location}` : ''}.\n\nOpen it: ${adminLink}`,
});
export const ownerEnquiry = (
  e: { name: string; eventType: string; date: string; venue: string },
  adminLink: string,
): Mail => ({
  subject: `New enquiry: ${e.name}, ${e.eventType}`,
  text:
    `${e.name} wrote about ${e.eventType}${e.date ? ` on ${formatDay(e.date)}` : ''}` +
    `${e.venue ? ` in ${e.venue}` : ''}.\n\nTheir number and message are in the dashboard: ${adminLink}`,
});
export const ownerPaymentToCheck = (b: BookingFacts, amount: number, adminLink: string): Mail => ({
  subject: `Payment to check: ${b.customerName}, ${formatINR(amount)}`,
  text: `${b.customerName} says they paid ${formatINR(amount)} for ${about(b)}.\nCheck your account, then mark it received or not received.\n\nOpen it: ${adminLink}`,
});
export const ownerCancelRequest = (b: BookingFacts, reason: string | null, adminLink: string): Mail => ({
  subject: `Cancellation requested: ${b.customerName}`,
  text: `${b.customerName} asked to cancel ${about(b)}.\nReason: ${reason ?? '(none given)'}\n\nOpen it: ${adminLink}`,
});
export const ownerRescheduleRequest = (
  b: BookingFacts,
  wanted: string[],
  note: string,
  adminLink: string,
): Mail => ({
  subject: `New dates requested: ${b.customerName}`,
  text: `${b.customerName} would like to move ${about(b)} to: ${dayList(wanted)}.\n${note ? `Note: ${note}\n` : ''}\nOpen it: ${adminLink}`,
});
export interface WaitingPayment {
  code: string;
  customerName: string;
  amount: number;
  waitedHours: number;
}
/** The daily reminder: payments waiting too long keep their dates blocked, so the owner is nudged. */
export const ownerWaitingReminder = (items: WaitingPayment[], hours: number, adminLink: string): Mail => ({
  subject: `${items.length} payment${items.length === 1 ? '' : 's'} waiting more than ${hours} hours`,
  text:
    `These payments have been waiting for you for more than ${hours} hours. Their dates stay blocked until you check them.\n\n` +
    items
      .map((i) => `- ${i.customerName} · ${formatINR(i.amount)} · ${i.code} · waiting ${i.waitedHours} hours`)
      .join('\n') +
    `\n\nOpen the list: ${adminLink}`,
});

export const ownerSelection = (
  b: BookingFacts,
  v: { picked: number; extra: number; cost: number; added: number },
  link: string,
): Mail => ({
  subject: `Selection received: ${v.picked} photos (${b.code})`,
  text:
    `The photo selection for ${about(b)} has been sent.\n\n` +
    `Photos picked: ${v.picked}\n` +
    `Extra photos: ${v.extra}${v.cost ? ` (${formatINR(v.cost)})` : ''}\n` +
    (v.added ? `The booking total moved by ${formatINR(v.added)} and is now ${formatINR(b.total)}.\n` : '') +
    `\nSee the selection:\n${link}`,
});

/** To the customer, on every send, and again if the studio's numbers lower what they owe. */
export const selectionReceived = (
  b: BookingFacts,
  v: {
    picked: number;
    extra: number;
    cost: number;
    added: number;
    price: number;
    paid: number;
    billed: boolean;
    byStudio: boolean;
  },
): Mail => {
  const money =
    v.billed && (v.cost > 0 || v.added !== 0)
      ? (v.extra > 0
          ? `Included at no extra cost: ${v.picked - v.extra}\nExtra: ${v.extra} × ${formatINR(v.price)} = ${formatINR(v.cost)}\n`
          : 'Extra photos: none\n') +
        `Booking total: ${formatINR(b.total)}` +
        (v.added ? ` (it was ${formatINR(b.total - v.added)})` : '') +
        `\nBalance due: ${formatINR(Math.max(0, b.total - v.paid))}\n\nYour booking:\n${b.link}`
      : '';
  return {
    subject: v.byStudio
      ? `Your photo selection charge has changed (${b.code})`
      : `We received your selection (${b.code})`,
    text:
      head(b) +
      (v.byStudio
        ? `We have changed what your ${v.picked} chosen photos cost.`
        : `We received your selection of ${v.picked} photos.`) +
      (money ? `\n\n${money}` : '') +
      sign(b),
  };
};
