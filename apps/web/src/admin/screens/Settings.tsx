import { useEffect, useState, type FormEvent } from 'react';
import { settingsInput } from '@studio/shared';
import { api } from '../api';
import { thumb, useSite } from '../media';
import { Field, Loading, Submit, Title, useDraft, useFeedback, useLoad } from '../ui';
import { uploads } from '../upload/browser';
import { Uploader } from '../upload/Uploader';

type Values = {
  studioName: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  whatsapp: string;
  instagram: string;
  aboutTitle: string;
  aboutBody: string;
  mapsUrl: string;
};
type Saved = Values & { aboutPhotoId: string | null };

const getSettings = async (): Promise<Saved> => {
  const raw = await api<Record<keyof Saved, string | null>>('GET', '/settings');
  return Object.fromEntries(
    Object.entries(raw).map(([k, v]) => [k, k === 'aboutPhotoId' ? v : (v ?? '')]),
  ) as unknown as Saved;
};

async function setAboutPhoto(aboutPhotoId: string | null) {
  const current = await getSettings();
  await api('PUT', '/settings', { ...current, aboutPhotoId });
  // The old photo is used nowhere else.
  if (current.aboutPhotoId && current.aboutPhotoId !== aboutPhotoId)
    await api('DELETE', `/photos/${current.aboutPhotoId}`).catch(() => {});
}

// Registered once, outside the component: the photo is attached even if the owner has left this screen.
const photoListeners = new Set<(error?: unknown) => void>();
uploads.onSaved((storyId, photoId) => {
  if (storyId !== null) return;
  setAboutPhoto(photoId).then(
    () => photoListeners.forEach((l) => l()),
    (err) => photoListeners.forEach((l) => l(err)),
  );
});

const FIELDS: {
  key: keyof Values;
  label: string;
  hint?: string;
  type?: string;
  mode?: 'tel' | 'email' | 'url' | 'numeric';
  rows?: number;
}[] = [
  { key: 'studioName', label: 'Studio name' },
  { key: 'tagline', label: 'Tagline', hint: 'The large line on the home page' },
  { key: 'phone', label: 'Phone number', mode: 'tel', type: 'tel' },
  {
    key: 'whatsapp',
    label: 'WhatsApp number',
    mode: 'tel',
    type: 'tel',
    hint: 'With the country code: 91 98765 43210',
  },
  { key: 'email', label: 'Email', mode: 'email', type: 'email' },
  { key: 'instagram', label: 'Instagram name' },
  { key: 'address', label: 'Address', rows: 3 },
  { key: 'mapsUrl', label: 'Google Maps link', mode: 'url', type: 'url' },
  { key: 'aboutTitle', label: 'About page heading' },
  { key: 'aboutBody', label: 'About page text', rows: 8, hint: 'Leave an empty line between paragraphs' },
];

export function Settings() {
  const { data, error, reload } = useLoad(getSettings, []);
  return (
    <>
      <Title>Studio details</Title>
      {!data ? <Loading error={error} onRetry={reload} /> : <Form saved={data} reload={reload} />}
    </>
  );
}

function Form({ saved: stored, reload }: { saved: Saved; reload: () => Promise<void> }) {
  const site = useSite();
  const { saved, fail, confirm } = useFeedback();
  const { aboutPhotoId, ...initial } = stored;
  const [values, set, clear] = useDraft<Values>('settings', initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const done = (err?: unknown) => {
      if (err) return fail(err);
      void reload();
      void saved(true);
    };
    photoListeners.add(done);
    return () => void photoListeners.delete(done);
  }, [reload, saved, fail]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = { ...values, whatsapp: values.whatsapp.replace(/\D/g, ''), aboutPhotoId };
    const parsed = settingsInput.safeParse(body);
    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0]);
        found[key] =
          key === 'phone' || key === 'whatsapp'
            ? 'Check this number'
            : key === 'email'
              ? 'Check this email address'
              : key === 'mapsUrl'
                ? 'The link must start with https://'
                : key === 'studioName'
                  ? 'Add the studio name'
                  : issue.message;
      }
      setErrors(found);
      document.querySelector<HTMLElement>(`[name="${Object.keys(found)[0]}"]`)?.focus();
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await api('PUT', '/settings', body);
      clear(parsed.data as Values);
      await reload();
      void saved(true);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function removePhoto() {
    const yes = await confirm({
      title: 'Remove the about page photo?',
      body: "The photo will be deleted. This can't be undone.",
      action: 'Remove photo',
    });
    if (!yes) return;
    try {
      await setAboutPhoto(null);
      await reload();
      void saved(true);
    } catch (err) {
      fail(err);
    }
  }

  return (
    <>
      <form onSubmit={submit} noValidate>
        {FIELDS.map((f) => (
          <Field key={f.key} label={f.label} hint={f.hint} error={errors[f.key]}>
            {(p) => {
              const props = {
                ...p,
                name: f.key,
                value: values[f.key],
                'aria-invalid': errors[f.key] ? true : undefined,
                onChange: (e: { target: { value: string } }) =>
                  set({ [f.key]: e.target.value } as Partial<Values>),
              };
              return f.rows ? (
                <textarea {...props} rows={f.rows} />
              ) : (
                <input {...props} type={f.type ?? 'text'} inputMode={f.mode} />
              );
            }}
          </Field>
        ))}
        <Submit busy={busy}>Save details</Submit>
      </form>

      <h2 className="a-subtitle">About page photo</h2>
      {aboutPhotoId && (
        <>
          <img className="a-preview" src={thumb(site, aboutPhotoId)} alt="Now on the about page" />
          <button type="button" className="a-link a-link--danger" onClick={removePhoto}>
            Remove photo
          </button>
        </>
      )}
      <Uploader storyId={null} single />
    </>
  );
}
