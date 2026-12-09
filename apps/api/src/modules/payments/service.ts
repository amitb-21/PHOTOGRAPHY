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
