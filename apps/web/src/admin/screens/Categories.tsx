import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { MoveButtons } from '../reorder';
import { Check, Dialog, Field, Loading, Submit, Title, useFeedback } from '../ui';
import { useResource } from '../queries';
import { CategoryPhotos } from './CategoryPhotos';
import { getCategories, type Category } from './portfolio';

export function Categories() {
  const { saved, fail, confirm } = useFeedback();
  const { data, error, reload, setData } = useResource(['categories'], getCategories);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<Category | null>(null);
  const [photosOf, setPhotosOf] = useState<Category | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
      await reload();
      void saved(true);
      return true;
    } catch (err) {
      fail(err);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    if (name.trim() && (await act(() => api('POST', '/categories', { name: name.trim() })))) setName('');
  }

  async function remove(c: Category) {
    setEditing(null);
    const yes = await confirm({
      title: `Delete “${c.name}”?`,
      body: "The category has no stories. This can't be undone.",
      action: 'Delete category',
    });
    if (yes) await act(() => api('DELETE', `/categories/${c.id}`));
  }

  return (
    <>
      <Title>Categories</Title>
      <p className="muted">The kinds of events you photograph. They appear on the site in this order.</p>
      <form onSubmit={add}>
        <Field label="New category">
          {(p) => (
            <input {...p} required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <Submit busy={busy} ghost>
          Add category
        </Submit>
      </form>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.length === 0 ? (
        <p className="muted">No categories yet. Add the first one above, for example Weddings.</p>
      ) : (
        <ul className="a-list">
          {data.map((c, i) => (
            <li key={c.id} className="a-card">
              <button type="button" className="a-item" onClick={() => setEditing(c)}>
                <strong>{c.name}</strong>
                <span className="a-meta">
                  {!c.visible && <span className="a-badge">Hidden</span>}
                  {c.storyCount} {c.storyCount === 1 ? 'story' : 'stories'} · Edit
                </span>
              </button>
              <button type="button" className="btn btn--ghost a-cp__open" onClick={() => setPhotosOf(c)}>
                Photos
              </button>
              <MoveButtons table="categories" list={data} index={i} name={c.name} apply={setData} />
            </li>
          ))}
        </ul>
      )}
      {photosOf && (
        <CategoryPhotos
          category={data?.find((c) => c.id === photosOf.id) ?? photosOf}
          onClose={() => setPhotosOf(null)}
          onChanged={reload}
        />
      )}
      {editing && (
        <Edit
          category={editing}
          onClose={() => setEditing(null)}
          onSave={async (next) => {
            if (await act(() => api('PUT', `/categories/${editing.id}`, next))) setEditing(null);
          }}
          onDelete={() => void remove(editing)}
        />
      )}
    </>
  );
}

function Edit({
  category,
  onClose,
  onSave,
  onDelete,
}: {
  category: Category;
  onClose: () => void;
  onSave: (v: { name: string; visible: boolean }) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(category.name);
  const [visible, setVisible] = useState(category.visible);
  return (
    <Dialog title="Edit category" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ name: name.trim(), visible });
        }}
      >
        <Field label="Name">
          {(p) => (
            <input {...p} required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <Check label="Show on the site" checked={visible} onChange={setVisible} />
        <div className="a-row">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn">
            Save
          </button>
        </div>
      </form>
      {category.storyCount === 0 ? (
        <button type="button" className="a-link a-link--danger" onClick={onDelete}>
          Delete category
        </button>
      ) : (
        <p className="a-hint">A category with stories can't be deleted. Hide it instead.</p>
      )}
    </Dialog>
  );
}
