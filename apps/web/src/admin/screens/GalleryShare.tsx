import { useState } from 'react';
import { api } from '../api';
import { useFeedback } from '../ui';
import { whatsappLink } from './bookingParts';

/** The link and PIN, by email or WhatsApp. */
export function GalleryShare(g: {
  id: string;
  customerName: string;
  customerEmail: string;
  phone: string;
  photos: number;
  link: string;
  pin: string | null;
}) {
  const { say, fail } = useFeedback();
  const [busy, setBusy] = useState(false);
  if (!g.photos || g.pin === null)
    return <p className="muted">Upload the photos, then send the link and PIN from here.</p>;
  const message = `Hello ${g.customerName}, your photos are ready to choose.\n${g.link}\nPIN: ${g.pin}`;
  return (
    <>
      <p className="a-hint">{g.link}</p>
      <div className="a-row">
        <button
          type="button"
          className="btn"
          disabled={busy || !g.customerEmail}
          onClick={async () => {
            setBusy(true);
            try {
              const { sentTo } = await api<{ sentTo: string }>('POST', `/galleries/${g.id}/share`);
              say(`Emailed to ${sentTo}.`);
            } catch (err) {
              fail(err);
            }
            setBusy(false);
          }}
        >
          Email the customer
        </button>
        <a
          className="btn btn--ghost"
          href={whatsappLink(g.phone, message)}
          target="_blank"
          rel="noopener noreferrer"
        >
          Send on WhatsApp
        </a>
        <button
          type="button"
          className="btn btn--ghost"
          onClick={() => navigator.clipboard.writeText(message).then(() => say('Copied.'), fail)}
        >
          Copy link and PIN
        </button>
      </div>
      {!g.customerEmail && <p className="a-hint">This booking has no email address.</p>}
    </>
  );
}
