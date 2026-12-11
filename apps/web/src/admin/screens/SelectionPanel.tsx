import { strToU8, zipSync } from 'fflate';
import { useState } from 'react';
import { api } from '../api';
import { KIT_BAT, KIT_LIST, KIT_SCRIPT, kitCsv, kitFolder, lightroomList, sizeFolder } from '../kit/kit';
import { useResource } from '../queries';
import { Field, Loading, useFeedback } from '../ui';

interface Selection {
  mediaBase: string;
  items: { id: string; path: string; key: string; printSize: string; quantity: number }[];
}

const SIZES = ['4x6', '5x7', '6x8', '8x12', '12x18', 'A4'];

/** What the customer picked: print sizes for some or all, and the ways to find the originals. */
export function SelectionPanel({
  id,
  customerName,
  code,
  thumbnails,
}: {
  id: string;
  customerName: string;
  code: string;
  /** False once the online copies are gone: names and sizes stay. */
  thumbnails: boolean;
}) {
  const { say, fail } = useFeedback();
  const list = useResource(['gallery', id, 'selection'], () =>
    api<Selection>('GET', `/galleries/${id}/selection`),
  );
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [size, setSize] = useState('');
  const [copies, setCopies] = useState('1');
  const [names, setNames] = useState('');

  if (!list.data) return <Loading error={list.error} onRetry={list.reload} />;
  const { items, mediaBase } = list.data;

  const toggle = (photoId: string) =>
    setTicked((now) => {
      const next = new Set(now);
      if (!next.delete(photoId)) next.add(photoId);
      return next;
    });

  async function setPrints(printSize: string, quantity: number) {
    try {
      await api('PUT', `/galleries/${id}/prints`, { ids: [...ticked], printSize, quantity });
      await list.reload();
      say(`Saved for ${ticked.size} photos.`);
      setTicked(new Set());
    } catch (err) {
      fail(err);
    }
  }

  function apply() {
    const n = Number(copies);
    if (!Number.isInteger(n) || n < 1 || n > 99)
      return fail(new Error('Copies: a whole number from 1 to 99'));
    void setPrints(size.trim(), n);
  }

  function downloadKit() {
    const csv = kitCsv(items, kitFolder(customerName, code));
    const zip = zipSync({ [KIT_SCRIPT]: strToU8(KIT_BAT), [KIT_LIST]: strToU8(csv) });
    const url = URL.createObjectURL(new Blob([zip as BlobPart], { type: 'application/zip' }));
    const a = Object.assign(document.createElement('a'), {
      href: url,
      download: `Selection kit - ${code}.zip`,
    });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function copyNames() {
    const text = lightroomList(items.map((i) => i.path));
    try {
      await navigator.clipboard.writeText(text);
      say(`Copied ${items.length} file names.`);
    } catch {
      setNames(text); // no clipboard here: show them to copy by hand
    }
  }

  return (
    <section aria-label="Selected photos">
      <h2 className="a-subtitle">Selected photos ({items.length})</h2>
      <div className="a-row">
        <button type="button" className="btn" onClick={downloadKit}>
          Download selection kit
        </button>
        <button type="button" className="btn btn--ghost" onClick={() => void copyNames()}>
          Copy filenames for Lightroom
        </button>
      </div>
      <ol className="a-hint" aria-label="How to use the kit">
        <li>Unzip the kit into your originals folder (the one you uploaded). Keep both files together.</li>
        <li>
          Double-click “{KIT_SCRIPT}”. It only copies, into a new “{kitFolder(customerName, code)}” folder.
        </li>
        <li>If Windows shows “Windows protected your PC”, click More info → Run anyway.</li>
        <li>
          If it still does not run, the file is marked as downloaded: right-click it → Properties → tick
          Unblock → OK, then double-click it again.
        </li>
      </ol>
      <p className="a-hint">
        In Lightroom, paste the names into the Library filter: Text, Filename, Contains.
      </p>
      {names && (
        <Field label="File names" hint="Select all and copy.">
          {(p) => <textarea {...p} readOnly rows={4} value={names} onFocus={(e) => e.target.select()} />}
        </Field>
      )}

      <h3 className="a-subtitle">Print sizes (optional)</h3>
      <p className="a-hint">Tick photos, then give them a size. The kit puts each size in its own folder.</p>
      <div className="a-row">
        <button
          type="button"
          className="btn btn--ghost"
          onClick={() =>
            setTicked(ticked.size === items.length ? new Set() : new Set(items.map((i) => i.id)))
          }
        >
          {ticked.size === items.length ? 'Untick all' : 'Tick all'}
        </button>
        <span role="status">{ticked.size} ticked</span>
      </div>
      <div className="a-row">
        <Field label="Print size">
          {(p) => (
            <input
              {...p}
              list="a-sizes"
              maxLength={20}
              value={size}
              onChange={(e) => setSize(e.target.value)}
            />
          )}
        </Field>
        <datalist id="a-sizes">
          {SIZES.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <Field label="Copies">
          {(p) => (
            <input {...p} inputMode="numeric" value={copies} onChange={(e) => setCopies(e.target.value)} />
          )}
        </Field>
      </div>
      <div className="a-row">
        <button type="button" className="btn" disabled={!ticked.size} onClick={apply}>
          Set for ticked
        </button>
        <button
          type="button"
          className="btn btn--ghost"
          disabled={!ticked.size}
          onClick={() => void setPrints('', 1)}
        >
          Clear size
        </button>
      </div>

      <ul className="a-picks" aria-label="Picked photos">
        {items.map((i) => (
          <li key={i.id}>
            <label>
              <input type="checkbox" checked={ticked.has(i.id)} onChange={() => toggle(i.id)} />
              {thumbnails && (
                <img src={`${mediaBase}/${i.key}-400.webp`} alt="" loading="lazy" decoding="async" />
              )}
              <span className="a-picks__name">{i.path}</span>
              <span className="muted">{sizeFolder(i.printSize, i.quantity) || 'No size'}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
