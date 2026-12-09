import {
  createBankMethod,
  createCashMethod,
  createPaymentRegistry,
  createUpiMethod,
  PaymentError,
  type PaymentMethod,
} from '@studio/payments';
import { allocateNumber, documentType, formatReceiptNumber, todayIST } from '@studio/booking-core';
import type { PaymentMethodId, PaymentSettingsInput } from '@studio/shared';
import type { PaymentSettings, PaymentSettingsRepository } from './repository';

export interface PaymentsServiceDeps {
  repo: PaymentSettingsRepository;
  now?: () => Date;
}

/** A method customers can really use: on, and with the details people need to pay. */
const usable = (s: PaymentSettings, m: PaymentMethodId) =>
  s.enabledMethods.includes(m) &&
  (m === 'cash' ||
    (m === 'upi' && s.upiId !== '' && s.upiName !== '') ||
    (m === 'bank' &&
      s.bankAccountName !== '' &&
      s.bankAccountNo !== '' &&
      s.ifsc !== '' &&
      s.bankName !== ''));

/** The methods that work right now, as plug-ins; a method with bad details is left out instead of breaking the page. */
function methodsFrom(s: PaymentSettings): PaymentMethod[] {
  const out: PaymentMethod[] = [];
  const add = (make: () => PaymentMethod) => {
    try {
      out.push(make());
    } catch (e) {
      if (!(e instanceof PaymentError)) throw e;
    }
  };
  if (usable(s, 'upi')) add(() => createUpiMethod({ vpa: s.upiId, payeeName: s.upiName }));
  if (usable(s, 'bank'))
    add(() =>
      createBankMethod({
        accountName: s.bankAccountName,
        accountNumber: s.bankAccountNo,
        ifsc: s.ifsc,
        bankName: s.bankName,
      }),
    );
  if (usable(s, 'cash')) add(() => createCashMethod({ placeText: 'At the studio' }));
  return out;
}

export function createPaymentsService({ repo, now = () => new Date() }: PaymentsServiceDeps) {
  return {
    /** For the owner's screen: the settings, the document type they produce and the next numbers. */
    async settings() {
      const s = await repo.settings();
      const today = todayIST(now());
      const receipt = allocateNumber({ fy: s.receiptFy, next: s.nextReceiptNo }, today);
      const refund = allocateNumber({ fy: s.refundFy, next: s.nextRefundNo }, today);
      // the counters and the studio name are not editable here
      const editable: Partial<typeof s> = { ...s };
      for (const k of ['receiptFy', 'nextReceiptNo', 'refundFy', 'nextRefundNo', 'studioName'] as const)
        delete editable[k];
      return {
        ...editable,
        documentType: documentType(s.gstin),
        nextReceiptNumber: formatReceiptNumber(s.receiptPrefix, receipt.fy, receipt.n),
        nextRefundNumber: formatReceiptNumber(s.refundPrefix, refund.fy, refund.n),
      };
    },
    async save(input: PaymentSettingsInput) {
      await repo.save(input);
    },

    /** What issuing a receipt needs: the next number, the document type, GST and the studio's details. */
    async receiptContext() {
      const s = await repo.settings();
      return {
        prefix: s.receiptPrefix,
        counter: { fy: s.receiptFy, next: s.nextReceiptNo },
        gstin: s.gstin,
        gstRateBp: s.gstRateBp,
        gstInclusive: s.gstInclusive,
        studio: await repo.studio(),
      };
    },

    /** What numbering a refund note needs: the next number and the studio's details. */
    async refundContext() {
      const s = await repo.settings();
      return {
        prefix: s.refundPrefix,
        counter: { fy: s.refundFy, next: s.nextRefundNo },
        studio: await repo.studio(),
      };
    },

    /** How to pay (UPI link, bank details…) for one method, or null when that method is off. Booking code never asks which method it is. */
    async instructions(methodId: string, amount: number, reference: string) {
      const registry = createPaymentRegistry(methodsFrom(await repo.settings()));
      return registry.has(methodId) ? registry.get(methodId).instructions({ amount, reference }) : null;
    },
    /** Checks a transaction reference (UTR) the customer typed; null when that method is off. */
    async checkReference(methodId: string, input: string | undefined) {
      const registry = createPaymentRegistry(methodsFrom(await repo.settings()));
      return registry.has(methodId)
        ? {
            needsReference: registry.get(methodId).needsReference,
            check: registry.get(methodId).checkReference(input),
          }
        : null;
    },

    /** What creating a booking needs: the methods that work, how long each holds, the refund tiers frozen into the booking, the code prefix. */
    async bookingTerms() {
      const s = await repo.settings();
      const methods = (['upi', 'bank', 'cash'] as const).filter((m) => usable(s, m));
      return {
        methods,
        holdHours: s.holdHours,
        refundPolicy: s.refundPolicy,
        bookingPrefix: s.bookingPrefix,
      };
    },

    /** What the public booking page may know: the methods that work, the refund policy and the hold lengths. No account numbers. */
    async publicOptions() {
      const s = await repo.settings();
      const methods = (['upi', 'bank', 'cash'] as const).filter((m) => usable(s, m));
      return {
        methods,
        holdHours: Object.fromEntries(methods.map((m) => [m, s.holdHours[m]])),
        refundPolicy: s.refundPolicy,
      };
    },
  };
}
export type PaymentsService = ReturnType<typeof createPaymentsService>;
