import { formatDay, todayIST } from '@studio/booking-core';
import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { Dialog, Field, Submit, useFeedback } from '../ui';

/** The end of a gallery: send the finished photos' link, then delete the online copies. */
export function GalleryFinish(g: {
  id: string;
  customerName: string;
  code: string;
  phone: string;
  status: string;
  deliveryUrl: string | null;
  deliveredAt: string | null;
  onChanged: () => Promise<unknown>;
}) {
  const { say, fail } = useFeedback();
  const [url, setUrl] = useState(g.deliveryUrl ?? '');
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);

  async function deliver(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api<{ sentTo: string | null }>('POST', `/galleries/${g.id}/deliver`, {
        url: url.trim(),
      });
      await g.onChanged();
      say(res.sentTo ? `Emailed to ${res.sentTo}.` : 'Saved, but not emailed. Send it on WhatsApp.');
    } catch (err) {
      fail(err);
    }
    setBusy(false);
  }

  const digits = g.phone.replace(/\D/g, '');
  const message = `Hello ${g.customerName}, your photos are ready (booking ${g.code}): ${g.deliveryUrl}`;
  return (
    <>
      <h2 className="a-subtitle">Finished photos</h2>
      <form onSubmit={deliver} noValidate>
        <Field label="Download link" hint="Google Drive or any other link where the finished photos are.">
          {(p) => <input {...p} type="url" value={url} onChange={(e) => setUrl(e.target.value)} />}
        </Field>
        {g.deliveredAt && <p className="a-hint">Sent on {formatDay(todayIST(new Date(g.deliveredAt)))}.</p>}
        <div className="a-row">
          <Submit busy={busy}>Save and email the customer</Submit>
          {g.deliveryUrl && (
            <a
              className="btn btn--ghost"
              target="_blank"
              rel="noreferrer"
              href={`https://wa.me/${digits.length === 10 ? `91${digits}` : digits}?text=${encodeURIComponent(message)}`}
            >
              Send link on WhatsApp
            </a>
          )}
        </div>
      </form>

      {g.status !== 'deleted' && (
        <div className="a-row">
          <button type="button" className="btn btn--ghost" onClick={() => setAsking(true)}>
            Work done: delete gallery
          </button>
        </div>
      )}
      {asking && (
        <Dialog title="Delete this gallery?" onClose={() => setAsking(false)}>
          <p>
            The online photos of {g.customerName} are deleted for good and their link stops working. File
            names, picks and print sizes are kept, and your originals are not touched.
          </p>
          {!g.deliveredAt && <p className="a-error">You have not sent the download link yet.</p>}
          <div className="a-row">
            <button type="button" className="btn btn--ghost" onClick={() => setAsking(false)}>
              Keep it
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api('DELETE', `/galleries/${g.id}`);
                  setAsking(false);
                  await g.onChanged();
                  say('Gallery deleted.');
                } catch (err) {
                  fail(err);
                }
                setBusy(false);
              }}
            >
              Delete the photos
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
