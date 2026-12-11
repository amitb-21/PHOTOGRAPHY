import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { photoUrl, type Gallery, type Photo } from './api';
import { downloadOne } from './download';
import { Heart } from './Heart';

/** One photo, large. A native <dialog>: focus stays inside and Esc closes. Arrows and swipes move. */
export function Lightbox(props: {
  gallery: Gallery;
  photos: Photo[];
  index: number;
  picked: boolean;
  locked: boolean;
  onToggle: (id: string) => void;
  onMove: (index: number) => void;
  onClose: () => void;
}) {
  const { gallery, photos, index } = props;
  const photo = photos[index]!;
  const dialog = useRef<HTMLDialogElement>(null);
  const start = useRef<number | null>(null);
  const shownId = useRef(photo.id);
  shownId.current = photo.id;
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const download = () => {
    setSaving(true);
    setProblem('');
    downloadOne(photoUrl(gallery, photo, 2048), photo.name)
      .catch((e: Error) => setProblem(e.message))
      .finally(() => setSaving(false));
  };

  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => {
      d.close();
      // back to the photo they were on, not the one they opened
      const tile = document.getElementById(`photo-${shownId.current}`);
      tile?.scrollIntoView({ block: 'nearest' });
      tile?.querySelector<HTMLElement>('.gl-open')?.focus({ preventScroll: true });
    };
  }, []);

  // the neighbours are fetched ahead, so stepping through is quick
  useEffect(() => {
    for (const p of [photos[index + 1], photos[index - 1]])
      if (p) new Image().src = photoUrl(gallery, p, 2048);
  }, [gallery, photos, index]);

  const step = (by: number) => {
    const next = index + by;
    if (next >= 0 && next < photos.length) props.onMove(next);
  };
  const up = (e: PointerEvent) => {
    if (start.current === null) return;
    const moved = e.clientX - start.current;
    start.current = null;
    if (Math.abs(moved) > 50) step(moved < 0 ? 1 : -1);
  };

  return (
    <dialog
      ref={dialog}
      className="gl-light"
      aria-label={`Photo ${index + 1} of ${photos.length}`}
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') step(1);
        if (e.key === 'ArrowLeft') step(-1);
      }}
    >
      <div className="gl-light__top">
        <span aria-live="polite">
          {(index + 1).toLocaleString('en-IN')} of {photos.length.toLocaleString('en-IN')}
        </span>
        {problem && <span role="alert">{problem}</span>}
        <span className="gl-light__actions">
          {gallery.downloads && (
            <button type="button" className="gl-light__btn" disabled={saving} onClick={download}>
              Download
            </button>
          )}
          <button type="button" className="gl-light__btn" onClick={props.onClose}>
            Close
          </button>
        </span>
      </div>
      <div
        className="gl-light__stage"
        onPointerDown={(e) => (start.current = e.clientX)}
        onPointerUp={up}
        onPointerCancel={() => (start.current = null)}
      >
        <img src={photoUrl(gallery, photo, 2048)} alt={photo.name} draggable={false} />
      </div>
      <div className="gl-light__bar">
        <button type="button" className="gl-light__btn" disabled={index === 0} onClick={() => step(-1)}>
          Previous
        </button>
        {props.locked ? (
          <span>{props.picked ? 'Selected' : ''}</span>
        ) : (
          <button
            type="button"
            className="gl-light__btn gl-light__heart"
            aria-pressed={props.picked}
            aria-label={`Select ${photo.name}`}
            onClick={() => props.onToggle(photo.id)}
          >
            <Heart filled={props.picked} />
          </button>
        )}
        <button
          type="button"
          className="gl-light__btn"
          disabled={index === photos.length - 1}
          onClick={() => step(1)}
        >
          Next
        </button>
      </div>
    </dialog>
  );
}
