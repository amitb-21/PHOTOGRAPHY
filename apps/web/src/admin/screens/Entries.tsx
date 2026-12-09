/** A list with add, edit, delete and ordering: used by films and testimonials. */
import { useState, type ReactNode } from 'react';
import { api } from '../api';
import { MoveButtons, type ReorderTable } from '../reorder';
import { Dialog, Loading, useFeedback } from '../ui';
import { useResource } from '../queries';

export function Entries<T extends { id: string }, V>({
  table,
  noun,
  empty,
  blank,
  toValues,
  toBody,
  label,
  fields,
}: {
  table: ReorderTable;
  noun: string;
  empty: string;
  blank: V;
  toValues: (item: T) => V;
  /** The request body, or a message saying what is missing. */
  toBody: (values: V) => { body: unknown } | { problem: string };
  label: (item: T) => { title: string; meta: ReactNode };
  fields: (values: V, set: (patch: Partial<V>) => void) => ReactNode;
}) {
  const { saved, fail, confirm } = useFeedback();
  const { data, error, reload, setData } = useResource(['entries', table], () =>
    api<Record<string, T[]>>('GET', `/${table}`).then((r) => r[table]!),
  );
  const [editing, setEditing] = useState<{ id: string | null; values: V } | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const open = (id: string | null, values: V) => {
    setProblem('');
    setEditing({ id, values });
  };

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
      setEditing(null);
      await reload();
      void saved(true);
    } catch (err) {
      setEditing(null);
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: T) {
    const draft = editing;
    setEditing(null);
    const yes = await confirm({
      title: `Delete this ${noun}?`,
      body: `“${label(item).title}” will be removed. This can't be undone.`,
      action: `Delete ${noun}`,
    });
    if (yes) await act(() => api('DELETE', `/${table}/${item.id}`));
    else setEditing(draft);
  }

  return (
    <>
      <button type="button" className="btn a-wide" onClick={() => open(null, blank)}>
        Add a {noun}
      </button>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <ul className="a-list">
          {data.map((item, i) => {
            const { title, meta } = label(item);
            return (
              <li key={item.id} className="a-card">
                <button type="button" className="a-item" onClick={() => open(item.id, toValues(item))}>
                  <strong>{title}</strong>
                  <span className="a-meta">{meta} · Edit</span>
                </button>
                <MoveButtons table={table} list={data} index={i} name={title} apply={setData} />
              </li>
            );
          })}
        </ul>
      )}
      {editing && (
        <Dialog title={editing.id ? `Edit ${noun}` : `New ${noun}`} onClose={() => setEditing(null)}>
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              const result = toBody(editing.values);
              if ('problem' in result) return setProblem(result.problem);
              void act(() =>
                editing.id
                  ? api('PUT', `/${table}/${editing.id}`, result.body)
                  : api('POST', `/${table}`, result.body),
              );
            }}
          >
            {fields(editing.values, (patch) => {
              setProblem('');
              setEditing((old) => old && { ...old, values: { ...old.values, ...patch } });
            })}
            {problem && (
              <p className="a-error" role="alert">
                {problem}
              </p>
            )}
            <div className="a-row">
              <button type="button" className="btn btn--ghost" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="submit" className="btn" disabled={busy}>
                {busy ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
          {editing.id && (
            <button
              type="button"
              className="a-link a-link--danger"
              onClick={() => void remove(data!.find((i) => i.id === editing.id)!)}
            >
              Delete {noun}
            </button>
          )}
        </Dialog>
      )}
    </>
  );
}
