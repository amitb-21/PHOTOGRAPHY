import { CHAPTERS, CHAPTER_NAMES, type Chapter } from '@studio/shared';
import { useState } from 'react';
import { api } from '../api';
import { thumb, useSite } from '../media';
import { Dialog, Field, Loading, useFeedback } from '../ui';
import { useResource } from '../queries';
import { Focus } from './Focus';
import type { Category, Photo } from './portfolio';

type Row = Photo & { storyId: string; storyTitle: string };

/**
 * Every photo of a category's stories in one place: tap one to change its focus point, ceremony or
 * description, or to make it the category's cover (the picture the site uses for the whole category).
 */
export function CategoryPhotos({
  category,
  onClose,
  onChanged,
}: {
  category: Category;
  onClose: () => void;
  /** The category itself changed (its cover), so the list behind should reload. */
  onChanged: () => Promise<void> | void;
}) {
  const site = useSite();
  const { saved, fail } = useFeedback();
  const { data, error, reload } = useResource(['category-photos', category.id], () =>
    api<{ photos: Row[] }>('GET', `/categories/${category.id}/photos`).then((r) => r.photos),
  );
  const [open, setOpen] = useState<string | null>(null);
  const [cover, setCover] = useState(category.coverPhotoId);
  const photo = data?.find((p) => p.id === open);

  async function act(work: () => Promise<unknown>, publicChange = true) {
    try {
      await work();
      await reload();
      await onChanged();
      void saved(publicChange);
    } catch (err) {
      fail(err);
    }
  }
  const update = (
    p: Row,
    patch: { alt?: string; focalX?: number; focalY?: number; chapter?: Chapter | null },
  ) => act(() => api('PUT', `/photos/${p.id}`, { alt: p.alt, ...patch }));
  const setCoverTo = (id: string | null) =>
    act(async () => {
      await api('PUT', `/categories/${category.id}`, {
        name: category.name,
        visible: category.visible,
        coverPhotoId: id,
      });
      setCover(id);
    });

  const stories = data ? [...new Map(data.map((p) => [p.storyId, p.storyTitle])).entries()] : [];
  return (
    <Dialog title={`Photos in ${category.name}`} onClose={onClose}>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.length === 0 ? (
        <p className="a-empty">No photos yet. Add photos inside a story and they appear here.</p>
      ) : (
        <>
          <p className="a-hint">
            Tap a photo to edit it. The photo marked Cover stands for the whole category on the website.
          </p>
          {stories.map(([storyId, title]) => (
            <section key={storyId} aria-label={title}>
              <h3 className="a-subtitle">{title}</h3>
              <ul className="a-cp">
                {data
                  .filter((p) => p.storyId === storyId)
                  .map((p, i) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        className="a-cp__tile"
                        onClick={() => setOpen(p.id)}
                        aria-label={`Edit photo ${i + 1} of ${title}`}
                      >
                        <img src={thumb(site, p.id)} alt={p.alt} loading="lazy" />
                        {cover === p.id && <span className="a-badge a-photo__cover">Cover</span>}
                      </button>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </>
      )}
      {photo && (
        <Dialog title="Edit photo" onClose={() => setOpen(null)}>
          <EditPhoto
            key={photo.id}
            photo={photo}
            isCover={cover === photo.id}
            onFocus={(x, y) => void update(photo, { focalX: x, focalY: y })}
            onChapter={(c) => void update(photo, { chapter: c })}
            onDescribe={(alt) => void act(() => api('PUT', `/photos/${photo.id}`, { alt }))}
            onCover={() => void setCoverTo(cover === photo.id ? null : photo.id)}
            onClose={() => setOpen(null)}
          />
        </Dialog>
      )}
      <div className="a-row">
        <button type="button" className="btn" onClick={onClose}>
          Done
        </button>
      </div>
    </Dialog>
  );
}

function EditPhoto({
  photo,
  isCover,
  onFocus,
  onChapter,
  onDescribe,
  onCover,
  onClose,
}: {
  photo: Row;
  isCover: boolean;
  onFocus: (x: number, y: number) => void;
  onChapter: (c: Chapter | null) => void;
  onDescribe: (alt: string) => void;
  onCover: () => void;
  onClose: () => void;
}) {
  const [alt, setAlt] = useState(photo.alt);
  const [chapter, setChapter] = useState(photo.chapter);
  return (
    <>
      <button type="button" className="btn btn--ghost a-wide" onClick={onCover}>
        {isCover ? 'Remove as category cover' : 'Use as category cover'}
      </button>
      <Field label="Ceremony" hint="Groups the photos into chapters on the story page">
        {(f) => (
          <select
            {...f}
            value={chapter ?? ''}
            onChange={(e) => {
              const next = (e.target.value || null) as Chapter | null;
              setChapter(next);
              onChapter(next);
            }}
          >
            <option value="">Not marked</option>
            {CHAPTERS.map((c) => (
              <option key={c} value={c}>
                {CHAPTER_NAMES[c]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Focus photo={photo} onSave={onFocus} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onDescribe(alt.trim());
        }}
      >
        <Field label="Description" hint="Read aloud to blind visitors and used by search engines">
          {(p) => <input {...p} maxLength={200} value={alt} onChange={(e) => setAlt(e.target.value)} />}
        </Field>
        <button type="submit" className="btn btn--ghost a-wide">
          Save description
        </button>
      </form>
      <div className="a-row">
        <button type="button" className="btn" onClick={onClose}>
          Done
        </button>
      </div>
    </>
  );
}
