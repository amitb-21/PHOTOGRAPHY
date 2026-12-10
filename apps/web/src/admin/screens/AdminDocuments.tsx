import { receiptSheet, refundSheet } from '../../documents/model';
import { downloadPdf } from '../../documents/pdf';
import type { ReceiptDoc, RefundDoc } from '../../booking/types';
import { api } from '../api';
import { useResource } from '../queries';
import { useFeedback } from '../ui';

/** The owner's copies of receipts and refund notes, drawn into PDFs in this browser. */
export function AdminDocuments({ bookingId, issued }: { bookingId: string; issued: number }) {
  const { fail } = useFeedback();
  const { data } = useResource(['booking-documents', bookingId, issued], () =>
    api<{ receipts: ReceiptDoc[]; refundNotes: RefundDoc[] }>('GET', `/bookings/${bookingId}/documents`),
  );
  if (!issued || !data) return null;
  const sheets = [...data.receipts.map(receiptSheet), ...data.refundNotes.map(refundSheet)];
  return (
    <div className="a-row" aria-label="Documents" role="group">
      {sheets.map((s) => (
        <button
          key={s.file}
          type="button"
          className="btn btn--ghost"
          onClick={() => void downloadPdf(s).catch(fail)}
        >
          Download {s.title.toLowerCase()} {s.head[0]![1]}
        </button>
      ))}
    </div>
  );
}
