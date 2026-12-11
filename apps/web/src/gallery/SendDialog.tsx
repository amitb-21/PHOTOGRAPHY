import { extraCost, extraPhotos, formatINR } from '@studio/booking-core';
import { useEffect, useRef, useState } from 'react';
import { photoUrl, type Gallery, type Photo } from './api';

/** The last look before sending: the picks, what they cost, and that they cannot be changed afterwards. */
export function SendDialog(props: {
  gallery: Gallery;
  picks: Photo[];
  onSend: () => Promise<void>;
  onClose: () => void;
}) {
  const { gallery, picks } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const d = dialog.current!;
    const back = document.activeElement as HTMLElement | null;
    d.showModal();
    return () => {
      d.close();
      back?.focus();
    };
  }, []);

  const extra = extraPhotos(picks.length, gallery.selectionLimit);
  const cost = extraCost(picks.length, gallery.selectionLimit, gallery.extraPrice);
  const many = `${picks.length.toLocaleString('en-IN')} ${picks.length === 1 ? 'photo' : 'photos'}`;

  return (
    <dialog
      ref={dialog}
      className="gl-send"
      aria-labelledby="gl-send-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) props.onClose();
      }}
    >
      <h2 id="gl-send-title">Send {many}?</h2>
      {extra > 0 && cost > 0 && (
        <p className="gl-send__cost">
          {extra.toLocaleString('en-IN')} more than your package includes: <strong>{formatINR(cost)}</strong>{' '}
          is added to your booking balance.
        </p>
      )}
      <p>After sending you cannot change your choice, unless the studio opens it again.</p>
      <ul className="gl-send__picks" aria-label="Your picks">
        {picks.map((p) => (
          <li key={p.id}>
            <img src={photoUrl(gallery, p, 400)} alt={p.name} loading="lazy" decoding="async" />
          </li>
        ))}
      </ul>
      {error && (
        <p className="gl-error" role="alert">
          {error}
        </p>
      )}
      <div className="gl-send__actions">
        <button type="button" className="btn btn--ghost" disabled={busy} onClick={props.onClose}>
          Keep choosing
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError('');
            props.onSend().catch((e: Error) => {
              setError(e.message);
              setBusy(false);
            });
          }}
        >
          {busy ? 'Sending…' : 'Send to the studio'}
        </button>
      </div>
    </dialog>
  );
}
