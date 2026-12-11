import { useState } from 'react';
import { photoUrl, type Gallery, type Photo } from './api';
import { downloadZip, partsOf } from './download';

/** "Download my selection": one button, or one per 200 photos. */
export function Downloads({ gallery, picks }: { gallery: Gallery; picks: Photo[] }) {
  const [busy, setBusy] = useState<{ part: number; done: number } | null>(null);
  const [error, setError] = useState('');
  const parts = partsOf(picks);

  async function get(part: number) {
    setError('');
    setBusy({ part, done: 0 });
    try {
      await downloadZip(
        parts[part]!.map((p) => ({ url: photoUrl(gallery, p, 2048), path: p.name })),
        parts.length > 1 ? `My photos ${part + 1} of ${parts.length}.zip` : 'My photos.zip',
        (done) => setBusy({ part, done }),
      );
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  }

  if (!parts.length) return null;
  return (
    <div className="gl-downloads">
      {parts.map((items, i) => (
        <button
          key={i}
          type="button"
          className="btn btn--ghost"
          disabled={busy !== null}
          onClick={() => void get(i)}
        >
          {busy?.part === i
            ? `Preparing ${busy.done} of ${items.length}…`
            : parts.length > 1
              ? `Download my selection, part ${i + 1} of ${parts.length}`
              : 'Download my selection'}
        </button>
      ))}
      <p className="gl-saved">Watermarked copies, for viewing and sharing.</p>
      {error && (
        <p className="gl-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
