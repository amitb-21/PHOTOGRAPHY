import { api } from '../api';
import { videoProvider } from '../lib/status';
import { Field, Title } from '../ui';
import { useResource } from '../queries';
import { Entries } from './Entries';

type Film = { id: string; storyId: string | null; categoryId: string | null; url: string; title: string };
type Values = { url: string; title: string; storyId: string; categoryId: string | null };

export function Films() {
  const { data: stories } = useResource(['stories-list'], () =>
    api<{ stories: { id: string; title: string }[] }>('GET', '/stories').then((r) => r.stories),
  );
  const storyName = (id: string | null) => stories?.find((s) => s.id === id)?.title;
  return (
    <>
      <Title>Films</Title>
      <p className="muted">Upload the film to YouTube or Vimeo, then paste its link here.</p>
      <Entries<Film, Values>
        table="videos"
        noun="film"
        empty="No films yet."
        blank={{ url: '', title: '', storyId: '', categoryId: null }}
        toValues={(f) => ({ url: f.url, title: f.title, storyId: f.storyId ?? '', categoryId: f.categoryId })}
        toBody={(v) => {
          const provider = videoProvider(v.url);
          if (!provider || !v.url.trim().startsWith('https://'))
            return { problem: 'Paste a YouTube or Vimeo link that starts with https://' };
          if (!v.title.trim()) return { problem: 'Give the film a title' };
          return {
            body: {
              provider,
              url: v.url.trim(),
              title: v.title.trim(),
              storyId: v.storyId || null,
              categoryId: v.storyId ? null : v.categoryId,
            },
          };
        }}
        label={(f) => ({ title: f.title, meta: storyName(f.storyId) ?? 'On the films page' })}
        fields={(v, set) => (
          <>
            <Field label="Link">
              {(p) => (
                <input
                  {...p}
                  type="url"
                  inputMode="url"
                  autoCapitalize="none"
                  placeholder="https://youtu.be/…"
                  value={v.url}
                  onChange={(e) => set({ url: e.target.value })}
                />
              )}
            </Field>
            <Field label="Title">
              {(p) => (
                <input
                  {...p}
                  maxLength={120}
                  value={v.title}
                  onChange={(e) => set({ title: e.target.value })}
                />
              )}
            </Field>
            <Field label="Also show in a story" hint="Every film appears on the films page">
              {(p) => (
                <select {...p} value={v.storyId} onChange={(e) => set({ storyId: e.target.value })}>
                  <option value="">No story</option>
                  {stories?.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </>
        )}
      />
    </>
  );
}
