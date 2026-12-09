import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import { storyInput } from '@studio/shared';
import { api } from '../api';
import { thumb, useSite } from '../media';
import { MoveButtons } from '../reorder';
import { Check, Field, Loading, Submit, Title, useDraft, useFeedback, useFocusError, useLoad } from '../ui';
import { uploads } from '../upload/browser';
import { Photos, type Photo } from './Photos';

export type Category = {
  id: string;
  name: string;
  visible: boolean;
  storyCount: number;
  coverPhotoId: string | null;
};
export type StoryRow = {
  id: string;
  categoryId: string;
  title: string;
  slug: string;
  venue: string | null;
  eventDate: string | null;
  description: string | null;
  coverPhotoId: string | null;
  published: boolean;
  featured: boolean;
};
export type StoryDetail = StoryRow & { photos: Photo[] };

export const getCategories = () =>
  api<{ categories: Category[] }>('GET', '/categories').then((r) => r.categories);

// ---------------------------------------------------------------- list
export function Stories() {
  const site = useSite();
  const { data, error, reload, setData } = useLoad(async () => {
    const [categories, { stories }] = await Promise.all([
      getCategories(),
      api<{ stories: (StoryRow & { photoCount: number; thumbId: string | null })[] }>('GET', '/stories'),
    ]);
    return { categories, stories };
  }, []);

  return (
    <>
      <Title>Stories</Title>
      <Link className="btn a-wide" href="/stories/new">
        New story
      </Link>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.stories.length === 0 ? (
        <>
          <p className="a-empty">No stories yet.</p>
          <p className="muted">A story is one event: its photos, the names, the venue and the date.</p>
        </>
      ) : (
        data.categories.map((category) => {
          const list = data.stories.filter((s) => s.categoryId === category.id);
          if (!list.length) return null;
          return (
            <section key={category.id} aria-label={category.name}>
              <h2 className="a-subtitle">
                {category.name}
                <span aria-hidden="true"> · {list.length}</span>
              </h2>
              <ul className="a-list a-list--stories">
                {list.map((story, i) => (
                  <li key={story.id} className="a-card">
                    <Link className="a-item a-item--story" href={`/stories/${story.id}`}>
                      {story.thumbId ? (
                        <img src={thumb(site, story.thumbId)} alt="" loading="lazy" />
                      ) : (
                        <span className="a-nothumb" />
                      )}
                      <span>
                        <strong>{story.title}</strong>
                        <span className="a-meta">
                          <span className={story.published ? 'a-badge a-badge--on' : 'a-badge'}>
                            {story.published ? 'On the site' : 'Draft'}
                          </span>
                          {story.photoCount} {story.photoCount === 1 ? 'photo' : 'photos'}
                        </span>
                      </span>
                    </Link>
                    {list.length > 1 && (
                      <MoveButtons
                        table="stories"
                        list={list}
                        index={i}
                        name={story.title}
                        apply={(next) =>
                          setData({
                            ...data,
                            stories: [...data.stories.filter((s) => s.categoryId !== category.id), ...next],
                          })
                        }
                      />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </>
  );
}

// ---------------------------------------------------------------- form
type Values = {
  title: string;
  categoryId: string;
  venue: string;
  eventDate: string;
  description: string;
  featured: boolean;
};
const blank: Values = {
  title: '',
  categoryId: '',
  venue: '',
  eventDate: '',
  description: '',
  featured: false,
};
const valuesOf = (s: StoryRow): Values => ({
  title: s.title,
  categoryId: s.categoryId,
  venue: s.venue ?? '',
  eventDate: s.eventDate ?? '',
  description: s.description ?? '',
  featured: s.featured,
});
const bodyOf = (v: Values) => ({
  ...v,
  venue: v.venue.trim() || null,
  eventDate: v.eventDate || null,
  description: v.description.trim() || null,
});

function StoryFields({
  values,
  set,
  categories,
  onCategoryAdded,
  errors,
}: {
  values: Values;
  set: (patch: Partial<Values>) => void;
  categories: Category[];
  onCategoryAdded: (c: Category) => void;
  errors: Record<string, string>;
}) {
  const { fail } = useFeedback();
  useFocusError(errors);
  const [name, setName] = useState('');
  const adding = categories.length === 0 || values.categoryId === 'new';

  async function addCategory() {
    if (!name.trim()) return;
    try {
      const { id } = await api<{ id: string }>('POST', '/categories', { name: name.trim() });
      onCategoryAdded({ id, name: name.trim(), visible: true, storyCount: 0, coverPhotoId: null });
      set({ categoryId: id });
      setName('');
    } catch (err) {
      fail(err);
    }
  }

  return (
    <>
      <Field label="Title" hint="For a wedding, the couple's names" error={errors.title}>
        {(p) => (
          <input
            {...p}
            required
            maxLength={120}
            value={values.title}
            onChange={(e) => set({ title: e.target.value })}
          />
        )}
      </Field>
      {categories.length > 0 && (
        <Field label="Category" error={errors.categoryId}>
          {(p) => (
            <select
              {...p}
              required
              value={values.categoryId}
              onChange={(e) => set({ categoryId: e.target.value })}
            >
              <option value="" disabled>
                Choose one
              </option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value="new">+ New category…</option>
            </select>
          )}
        </Field>
      )}
      {adding && (
        <Field
          label="New category name"
          hint="For example Weddings or Sangeet"
          error={categories.length ? undefined : errors.categoryId}
        >
          {(p) => (
            <div className="a-password">
              <input
                {...p}
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void addCategory();
                  }
                }}
              />
              <button type="button" className="a-small" onClick={addCategory}>
                Add
              </button>
            </div>
          )}
        </Field>
      )}
      <Field label="Venue or city" error={errors.venue}>
        {(p) => (
          <input
            {...p}
            maxLength={120}
            value={values.venue}
            onChange={(e) => set({ venue: e.target.value })}
          />
        )}
      </Field>
      <Field label="Event date" error={errors.eventDate}>
        {(p) => (
          <input
            {...p}
            type="date"
            value={values.eventDate}
            onChange={(e) => set({ eventDate: e.target.value })}
          />
        )}
      </Field>
      <Field label="A few lines about the day" error={errors.description}>
        {(p) => (
          <textarea
            {...p}
            rows={4}
            maxLength={4000}
            value={values.description}
            onChange={(e) => set({ description: e.target.value })}
          />
        )}
      </Field>
      <Check
        label="Show on the home page"
        checked={values.featured}
        onChange={(featured) => set({ featured })}
      />
    </>
  );
}

function check(values: Values) {
  const errors: Record<string, string> = {};
  if (!values.title.trim()) errors.title = 'Give the story a title';
  if (!values.categoryId || values.categoryId === 'new') errors.categoryId = 'Choose or add a category';
  if (Object.keys(errors).length) return errors;
  const parsed = storyInput.safeParse(bodyOf(values));
  for (const issue of parsed.success ? [] : parsed.error.issues)
    errors[String(issue.path[0])] = issue.message;
  return errors;
}

export function NewStory() {
  const [, navigate] = useLocation();
  const { fail } = useFeedback();
  const [values, set, clear] = useDraft<Values>('story:new', blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const { data: categories, error, reload, setData } = useLoad(getCategories, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found = check(values);
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      const { id } = await api<{ id: string }>('POST', '/stories', bodyOf(values));
      clear();
      navigate(`/stories/${id}`);
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  }

  return (
    <>
      <Link className="a-back" href="/">
        ‹ All stories
      </Link>
      <Title>New story</Title>
      {!categories ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <form onSubmit={submit} noValidate>
          <StoryFields
            values={values}
            set={set}
            categories={categories}
            errors={errors}
            onCategoryAdded={(c) => setData([...categories, c])}
          />
          <p className="a-hint">It stays a draft. You add photos next, then publish.</p>
          <Submit busy={busy}>Save and add photos</Submit>
        </form>
      )}
    </>
  );
}

export function Story({ id }: { id: string }) {
  const { data, error, reload, setData } = useLoad(async () => {
    const [story, categories] = await Promise.all([
      api<StoryDetail>('GET', `/stories/${id}`),
      getCategories(),
    ]);
    return { story, categories };
  }, [id]);
  const changePhotos = useCallback(
    (change: (photos: Photo[]) => Photo[]) =>
      setData((d) => d && { ...d, story: { ...d.story, photos: change(d.story.photos) } }),
    [setData],
  );
  // An uploaded photo is added to what is on screen; the story is read again only when the batch is done.
  const loaded = useRef(false);
  loaded.current = data !== null;
  useEffect(
    () =>
      uploads.onSaved((storyId, photo) => {
        if (storyId !== id) return;
        if (!loaded.current) return void reload(); // still loading: that answer may be older than this photo
        changePhotos((photos) => [
          ...photos.filter((p) => p.id !== photo.id),
          { ...photo, alt: '', focalX: 0.5, focalY: 0.35, chapter: null },
        ]);
      }),
    [id, reload, changePhotos],
  );
  return (
    <>
      <Link className="a-back" href="/">
        ‹ All stories
      </Link>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <Editor {...data} reload={reload} changePhotos={changePhotos} />
      )}
    </>
  );
}

function Editor({
  story,
  categories,
  reload,
  changePhotos,
}: {
  story: StoryDetail;
  categories: Category[];
  reload: () => Promise<void>;
  changePhotos: (change: (photos: Photo[]) => Photo[]) => void;
}) {
  const [, navigate] = useLocation();
  const { saved, fail, confirm, say } = useFeedback();
  const [values, set, clear] = useDraft<Values>(`story:${story.id}`, valuesOf(story));
  const [extra, setExtra] = useState<Category[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(values) !== JSON.stringify(valuesOf(story));
  const all = [...categories, ...extra.filter((c) => !categories.some((k) => k.id === c.id))];

  // Drop a stored draft that matches what is saved.
  useEffect(() => {
    if (!dirty) clear();
  }, [dirty]);

  async function store() {
    const found = check(values);
    setErrors(found);
    if (Object.keys(found).length) return false;
    await api('PUT', `/stories/${story.id}`, {
      ...bodyOf(values),
      published: story.published,
      coverPhotoId: story.coverPhotoId,
    });
    clear();
    await reload();
    return true;
  }

  async function act(work: () => Promise<void>) {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  const togglePublish = () =>
    act(async () => {
      const publish = !story.published;
      if (publish && story.photos.length === 0) return say('Add at least one photo, then publish.');
      if (dirty && !(await store())) return;
      await api('PATCH', `/stories/${story.id}`, { published: publish });
      await reload();
      void saved(true);
    });

  const remove = async () => {
    const photos = story.photos.length;
    const yes = await confirm({
      title: `Delete “${story.title}”?`,
      body: `The story and its ${photos} ${photos === 1 ? 'photo' : 'photos'} will be deleted. This can't be undone. To take it off the site and keep it, unpublish it instead.`,
      action: 'Delete story',
    });
    if (!yes) return;
    await act(async () => {
      await api('DELETE', `/stories/${story.id}`);
      clear();
      navigate('/', { replace: true });
      void saved(story.published);
    });
  };

  return (
    <>
      <Title>{story.title}</Title>
      <div className="a-status">
        <p>
          <span className={story.published ? 'a-badge a-badge--on' : 'a-badge'}>
            {story.published ? 'On the site' : 'Draft'}
          </span>
          {story.published ? 'Visitors can see this story.' : 'Only you can see this story.'}
        </p>
        <button
          type="button"
          className={story.published ? 'btn btn--ghost' : 'btn'}
          disabled={busy}
          onClick={togglePublish}
        >
          {story.published ? 'Unpublish' : 'Publish'}
        </button>
      </div>

      <Photos story={story} reload={reload} changePhotos={changePhotos} />

      <h2 className="a-subtitle">Details</h2>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void act(async () => {
            if (await store()) void saved(story.published);
          });
        }}
      >
        <StoryFields
          values={values}
          set={set}
          categories={all}
          errors={errors}
          onCategoryAdded={(c) => setExtra([...extra, c])}
        />
        {dirty && <p className="a-hint">You have unsaved changes.</p>}
        <Submit busy={busy}>Save details</Submit>
      </form>

      <button type="button" className="a-link a-link--danger" disabled={busy} onClick={remove}>
        Delete this story
      </button>
    </>
  );
}
