import { memo } from 'react';
import { photoUrl, type Gallery, type Photo } from './api';
import { Heart } from './Heart';

/**
 * Every photo is in the page (so it can be reached by keyboard and found again), but a thumbnail is only fetched
 * and drawn when it comes near the screen (`loading="lazy"`, `content-visibility` in the CSS).
 */
export function Grid(props: {
  gallery: Gallery;
  photos: Photo[];
  picked: Set<string>;
  locked: boolean;
  onToggle: (id: string) => void;
  onOpen: (index: number) => void;
}) {
  return (
    <ul className="gl-grid" aria-label="Photos">
      {props.photos.map((p, i) => (
        <Tile
          key={p.id}
          src={photoUrl(props.gallery, p, 400)}
          id={p.id}
          name={p.name}
          index={i}
          picked={props.picked.has(p.id)}
          locked={props.locked}
          onToggle={props.onToggle}
          onOpen={props.onOpen}
        />
      ))}
    </ul>
  );
}

const Tile = memo(function Tile(p: {
  src: string;
  id: string;
  name: string;
  index: number;
  picked: boolean;
  locked: boolean;
  onToggle: (id: string) => void;
  onOpen: (index: number) => void;
}) {
  return (
    <li className="gl-tile" data-picked={p.picked || undefined} id={`photo-${p.id}`}>
      <button
        type="button"
        className="gl-open"
        aria-label={`Open ${p.name}`}
        onClick={() => p.onOpen(p.index)}
      >
        <img src={p.src} alt="" loading="lazy" decoding="async" />
      </button>
      {p.locked ? (
        p.picked && (
          <span className="gl-heart" aria-label="Selected" role="img">
            <Heart filled />
          </span>
        )
      ) : (
        <button
          type="button"
          className="gl-heart"
          aria-pressed={p.picked}
          aria-label={`Select ${p.name}`}
          onClick={() => p.onToggle(p.id)}
        >
          <Heart filled={p.picked} />
        </button>
      )}
    </li>
  );
});
