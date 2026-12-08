import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  type Announcements,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { CHAPTERS, CHAPTER_NAMES, type Chapter } from '@studio/shared';
import { orientation } from '../../lib/focal';
import { api } from '../api';
import { move } from '../lib/status';
import { thumb, useSite } from '../media';
import { useReorder } from '../reorder';
import { Dialog, Field, useFeedback } from '../ui';
import { uploads } from '../upload/browser';
import { isActive } from '../upload/queue';
import { Uploader } from '../upload/Uploader';
import { Focus } from './Focus';
import type { StoryDetail } from './Stories';

export type Photo = {
  id: string;
  width: number;
  height: number;
  alt: string;
  focalX: number;
  focalY: number;
  chapter: Chapter | null;
};
const SHAPE = { landscape: 'Wide', portrait: 'Tall', square: 'Square' };

export function Photos({
  story,
  reload,
  changePhotos,
}: {
  story: StoryDetail;
  reload: () => Promise<void>;
  changePhotos: (change: (photos: Photo[]) => Photo[]) => void;
}) {
  const { saved, fail, confirm } = useFeedback();
  const reorder = useReorder('photos');
  const { photos } = story;
  const [open, setOpen] = useState<string | null>(null);
  // photos that were already here when the screen opened do not play the arrival
  const [before] = useState(() => new Set(photos.map((p) => p.id)));

  // A yes/no snapshot: upload progress ticks must not redraw the whole photo grid on a phone.
  const busy = useSyncExternalStore(uploads.subscribe, () =>
    uploads.getSnapshot().some((i) => i.storyId === story.id && isActive(i)),
  );
  // When a batch ends, read the story once and say when the site will change.
  const wasBusy = useRef(busy);
  const added = useRef(0);
  useEffect(
    () =>
      uploads.onSaved((storyId) => {
        if (storyId === story.id) added.current++;
      }),
    [story.id],
  );
  useEffect(() => {
    if (wasBusy.current && !busy) {
      void reload();
      if (added.current > 0) void saved(story.published);
      added.current = 0;
    }
    wasBusy.current = busy;
  }, [busy, story.published, reload, saved]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const order = (from: number, to: number) =>
    reorder(
      photos,
      move(photos, from, to),
      // keeps any photo that arrived from an upload while the new order was being saved
      (list) => changePhotos((now) => [...list, ...now.filter((p) => !list.some((q) => q.id === p.id))]),
      story.published,
    );
  const index = photos.findIndex((p) => p.id === open);
  // What a screen reader hears while a photo is dragged with the keyboard: positions, never internal ids.
  const at = (id: string | number) =>
    `position ${photos.findIndex((p) => p.id === id) + 1} of ${photos.length}`;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up the photo at ${at(active.id)}.`,
    onDragOver: ({ over }) => (over ? `Now at ${at(over.id)}.` : undefined),
    onDragEnd: ({ over }) => (over ? `Photo dropped at ${at(over.id)}.` : 'Photo dropped.'),
    onDragCancel: () => 'Move cancelled. The photo is where it was.',
  };

  async function act(work: () => Promise<unknown>) {
    try {
      await work();
      await reload();
      void saved(story.published);
    } catch (err) {
      fail(err);
    }
  }

  const setCover = (id: string) =>
    act(() =>
      api('PUT', `/stories/${story.id}`, {
        categoryId: story.categoryId,
        title: story.title,
        venue: story.venue,
        eventDate: story.eventDate,
        description: story.description,
        published: story.published,
        featured: story.featured,
        coverPhotoId: id,
      }),
    );

  /** Marks this photo, or this one and every photo after it (photos are in the order of the day). */
  const mark = (from: number, chapter: Chapter | null, onwards: boolean) =>
    act(async () => {
      for (const photo of photos.slice(from, onwards ? photos.length : from + 1))
        await api('PUT', `/photos/${photo.id}`, { alt: photo.alt, chapter });
    });

  async function remove(id: string) {
    setOpen(null);
    const yes = await confirm({
      title: 'Delete this photo?',
      body: "It can't be undone.",
      action: 'Delete photo',
    });
    if (yes) await act(() => api('DELETE', `/photos/${id}`));
  }

  return (
    <section aria-labelledby="photos-title">
      <h2 className="a-subtitle" id="photos-title">
        Photos ({photos.length})
      </h2>
      <Uploader storyId={story.id} />
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        accessibility={{
          announcements,
          screenReaderInstructions: {
            draggable:
              'Press space to pick the photo up, the arrow keys to move it, space to drop it, or escape to cancel.',
          },
        }}
        onDragEnd={({ active, over }) => {
          if (!over) return;
          void order(
            photos.findIndex((p) => p.id === active.id),
            photos.findIndex((p) => p.id === over.id),
          );
        }}
      >
        <SortableContext items={photos} strategy={rectSortingStrategy}>
          <ul className="a-photos">
            {photos.map((photo, i) => (
              <Tile
                key={photo.id}
                photo={photo}
                number={i + 1}
                fresh={!before.has(photo.id)}
                cover={story.coverPhotoId ? photo.id === story.coverPhotoId : i === 0}
                onOptions={() => setOpen(photo.id)}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {open && index >= 0 && (
        <Options
          key={open}
          photo={photos[index]!}
          index={index}
          total={photos.length}
          onClose={() => setOpen(null)}
          onMove={(to) => void order(index, to)}
          onCover={() => {
            setOpen(null);
            void setCover(open);
          }}
          onDescribe={(alt) => {
            setOpen(null);
            void act(() => api('PUT', `/photos/${open}`, { alt }));
          }}
          onDelete={() => void remove(open)}
          onFocus={(focalX, focalY) =>
            void act(() => api('PUT', `/photos/${open}`, { alt: photos[index]!.alt, focalX, focalY }))
          }
          onChapter={(chapter, onwards) => void mark(index, chapter, onwards)}
        />
      )}
    </section>
  );
}

function Tile({
  photo,
  number,
  fresh,
  cover,
  onOptions,
}: {
  photo: Photo;
  number: number;
  fresh: boolean;
  cover: boolean;
  onOptions: () => void;
}) {
  const site = useSite();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({
      id: photo.id,
    });
  return (
    <li
      ref={setNodeRef}
      className={['a-photo', isDragging && 'is-dragging', fresh && 'is-new'].filter(Boolean).join(' ')}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <img
        src={thumb(site, photo.id)}
        alt={photo.alt || `Photo ${number}`}
        loading="lazy"
        draggable={false}
      />
      {cover && <span className="a-badge a-photo__cover">Cover</span>}
      <p className="a-photo__tags">
        <span className="a-badge">{SHAPE[orientation(photo.width, photo.height)]}</span>
        {photo.chapter && <span className="a-badge">{CHAPTER_NAMES[photo.chapter]}</span>}
      </p>
      <div className="a-photo__bar">
        <button
          type="button"
          ref={setActivatorNodeRef}
          className="a-icon a-handle"
          {...attributes}
          {...listeners}
          aria-label={`Drag photo ${number} to reorder`}
        >
          ⠿
        </button>
        <button
          type="button"
          className="a-icon"
          aria-label={`Options for photo ${number}`}
          onClick={onOptions}
        >
          ⋯
        </button>
      </div>
    </li>
  );
}

function Options(props: {
  photo: Photo;
  index: number;
  total: number;
  onClose: () => void;
  onMove: (to: number) => void;
  onCover: () => void;
  onDescribe: (alt: string) => void;
  onDelete: () => void;
  onFocus: (x: number, y: number) => void;
  onChapter: (chapter: Chapter | null, onwards: boolean) => void;
}) {
  const { photo, index, total } = props;
  const [alt, setAlt] = useState(photo.alt);
  const [chapter, setChapter] = useState(photo.chapter);
  const first = index === 0;
  const last = index === total - 1;
  return (
    <Dialog title={`Photo ${index + 1} of ${total}`} onClose={props.onClose}>
      <div className="a-row" role="group" aria-label="Position">
        <button
          type="button"
          className="btn btn--ghost"
          aria-disabled={first}
          onClick={() => props.onMove(index - 1)}
        >
          Move earlier
        </button>
        <button
          type="button"
          className="btn btn--ghost"
          aria-disabled={last}
          onClick={() => props.onMove(index + 1)}
        >
          Move later
        </button>
        <button
          type="button"
          className="btn btn--ghost"
          aria-disabled={first}
          onClick={() => props.onMove(0)}
        >
          Move to start
        </button>
      </div>
      <button type="button" className="btn btn--ghost a-wide" onClick={props.onCover}>
        Use as cover
      </button>
      <Field label="Ceremony" hint="Groups the photos into chapters on the story page">
        {(f) => (
          <select
            {...f}
            value={chapter ?? ''}
            onChange={(e) => {
              const next = (e.target.value || null) as Chapter | null;
              setChapter(next);
              props.onChapter(next, false);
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
      {!last && (
        <button
          type="button"
          className="btn btn--ghost a-wide"
          onClick={() => props.onChapter(chapter, true)}
        >
          {chapter
            ? `Mark all photos from here on as ${CHAPTER_NAMES[chapter]}`
            : 'Unmark all photos from here on'}
        </button>
      )}
      <Focus photo={photo} onSave={props.onFocus} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          props.onDescribe(alt.trim());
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
        <button type="button" className="a-link a-link--danger" onClick={props.onDelete}>
          Delete photo
        </button>
        <button type="button" className="btn" onClick={props.onClose}>
          Done
        </button>
      </div>
    </Dialog>
  );
}
