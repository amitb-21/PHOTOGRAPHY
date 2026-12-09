import { useState, type PointerEvent } from 'react';
import { objectPosition } from '../../lib/focal';
import { thumb, useSite } from '../media';
import { Field } from '../ui';
import type { Photo } from './portfolio';

// The shapes the public site cuts photos into (docs/DESIGN.md §9).
const SLOTS = [
  ['wide', 'Home, computer'],
  ['tall', 'Home, phone'],
  ['card', 'Card'],
  ['arch', 'Arch'],
  ['circle', 'Circle'],
] as const;

const round = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;

/** Tap the most important spot; the previews show what each shape keeps. */
export function Focus({ photo, onSave }: { photo: Photo; onSave: (x: number, y: number) => void }) {
  const site = useSite();
  const [point, setPoint] = useState({ x: photo.focalX, y: photo.focalY });
  const src = thumb(site, photo.id);
  const changed = point.x !== photo.focalX || point.y !== photo.focalY;
  const position = objectPosition(point.x, point.y);

  const tap = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setPoint({
      x: round((e.clientX - box.left) / box.width),
      y: round((e.clientY - box.top) / box.height),
    });
  };

  return (
    <fieldset className="a-focus">
      <legend>Focus point</legend>
      <p className="a-focus__hint">
        Tap the face or detail that must stay in view when the site trims this photo.
      </p>
      {/* the sliders below do the same from the keyboard */}
      <div className="a-focus__pick" onPointerDown={tap}>
        <img src={src} width={photo.width} height={photo.height} alt="" draggable={false} />
        <span
          className="a-focus__dot"
          style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
          aria-hidden="true"
        />
      </div>
      <ul className="a-focus__slots" aria-label="How the site will show it">
        {SLOTS.map(([slot, name]) => (
          <li key={slot}>
            <span className={`a-focus__slot a-focus__slot--${slot}`}>
              <img src={src} alt="" style={{ objectPosition: position }} />
            </span>
            <span>{name}</span>
          </li>
        ))}
      </ul>
      <Field label="Left to right">
        {(p) => (
          <input
            {...p}
            type="range"
            min={0}
            max={100}
            value={Math.round(point.x * 100)}
            onChange={(e) => setPoint({ ...point, x: round(Number(e.target.value) / 100) })}
          />
        )}
      </Field>
      <Field label="Top to bottom">
        {(p) => (
          <input
            {...p}
            type="range"
            min={0}
            max={100}
            value={Math.round(point.y * 100)}
            onChange={(e) => setPoint({ ...point, y: round(Number(e.target.value) / 100) })}
          />
        )}
      </Field>
      <button
        type="button"
        className="btn btn--ghost a-wide"
        aria-disabled={!changed}
        onClick={() => changed && onSave(point.x, point.y)}
      >
        Save focus point
      </button>
    </fieldset>
  );
}
