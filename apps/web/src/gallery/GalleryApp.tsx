import { extraCost, extraPhotos, formatINR } from '@studio/booking-core';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { asError } from '../booking/http';
import { loadGallery, saveSelections, submitSelection, unlockGallery, type Gallery } from './api';
import { Grid } from './Grid';
import { Lightbox } from './Lightbox';
import { createSaver, type SaveState } from './saver';
import { Downloads } from './Downloads';
import { SendDialog } from './SendDialog';
import './gallery.css';

type Screen = 'loading' | 'pin' | 'gone' | 'error' | 'open';

const count = (n: number) => n.toLocaleString('en-IN');

export default function GalleryApp() {
  const [id] = useState(() => new URLSearchParams(location.search).get('g') ?? '');
  const [screen, setScreen] = useState<Screen>(id ? 'loading' : 'gone');
  const [gallery, setGallery] = useState<Gallery | null>(null);
  const [problem, setProblem] = useState('');
  /** Raised on every load: the picks then start again from what the server holds. */
  const [loads, setLoads] = useState(0);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      setGallery(await loadGallery(id));
      setLoads((n) => n + 1);
      setScreen('open');
    } catch (e) {
      const err = asError(e);
      if (err.status === 401) setScreen('pin');
      else if (err.status === 404) setScreen('gone');
      else {
        setProblem(err.message);
        setScreen('error');
      }
    }
  }, [id]);
  useEffect(() => {
    if (id) void load();
  }, [id, load]);

  if (screen === 'loading') return <p role="status">Opening your gallery…</p>;
  if (screen === 'gone')
    return (
      <p>
        This gallery is not available. Check the link, or <a href="/contact/">ask the studio</a>.
      </p>
    );
  if (screen === 'error')
    return (
      <div className="gl-pin">
        <p role="alert">{problem}</p>
        <button type="button" className="btn" onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  if (screen === 'pin') return <PinForm id={id} onOpen={load} />;
  const reloaded = (why: string) => {
    setNotice(why);
    return load();
  };
  return (
    <>
      {notice && (
        <p className="gl-notice" role="alert">
          {notice}
        </p>
      )}
      <Selection key={loads} id={id} gallery={gallery!} again={loads > 1} onChanged={reloaded} />
    </>
  );
}

function PinForm({ id, onOpen }: { id: string; onOpen: () => Promise<void> }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function open(e: FormEvent) {
    e.preventDefault();
    if (pin.length !== 6) {
      setError('The PIN has 6 digits.');
      return input.current?.focus();
    }
    setBusy(true);
    setError('');
    try {
      await unlockGallery(id, pin);
      await onOpen();
    } catch (err) {
      setError(asError(err).message);
      input.current?.select();
    }
    setBusy(false);
  }

  return (
    <form className="gl-pin" onSubmit={open} noValidate>
      <label htmlFor="gl-pin">Enter the PIN the studio sent you</label>
      <input
        ref={input}
        id="gl-pin"
        inputMode="numeric"
        autoComplete="off"
        maxLength={6}
        value={pin}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'gl-pin-error' : undefined}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
      />
      {error && (
        <p id="gl-pin-error" className="gl-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn" disabled={busy}>
        {busy ? 'Opening…' : 'Open gallery'}
      </button>
    </form>
  );
}

const SAVE_TEXT: Record<SaveState, string> = {
  saved: 'Saved',
  saving: 'Saving…',
  retrying: 'Not saved yet. Trying again…',
};

function Selection({
  id,
  gallery,
  again,
  onChanged,
}: {
  id: string;
  gallery: Gallery;
  /** Loaded again while on the page, usually because the selection was just sent. */
  again: boolean;
  onChanged: (why: string) => Promise<void>;
}) {
  const { photos, selectionLimit: limit, extraPrice } = gallery;
  const open = gallery.status === 'open';
  const [picked, setPicked] = useState(() => new Set(photos.filter((p) => p.on).map((p) => p.id)));
  // once sent, the page opens on what was picked
  const [onlyPicked, setOnlyPicked] = useState(!open);
  const [sending, setSending] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const [saved, setSaved] = useState<SaveState>('saved');
  const pickedNow = useRef(picked);
  pickedNow.current = picked;
  // after sending, the button that was pressed is gone: move to the message that says it arrived
  const intro = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (again && !open) intro.current?.focus({ preventScroll: true });
  }, []);

  const [saver] = useState(() =>
    createSaver({
      send: async (changes) => void (await saveSelections(id, changes)),
      onState: setSaved,
      fatal: (e) => {
        const status = asError(e).status;
        // sent from elsewhere, the pass ran out, or the gallery is gone: show what the server has
        if (status !== 401 && status !== 404 && status !== 409) return false;
        void onChanged(status === 409 ? 'Your selection was already sent from another device.' : '');
        return true;
      },
    }),
  );
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (saver.pending()) e.preventDefault();
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') saver.leave();
    };
    const leaving = () => saver.leave();
    window.addEventListener('beforeunload', warn);
    window.addEventListener('pagehide', leaving);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('pagehide', leaving);
      document.removeEventListener('visibilitychange', hidden);
      saver.stop();
    };
  }, [saver]);

  const toggle = useCallback(
    (photoId: string) => {
      const on = !pickedNow.current.has(photoId);
      const next = new Set(pickedNow.current);
      if (on) next.add(photoId);
      else next.delete(photoId);
      pickedNow.current = next;
      setPicked(next);
      saver.set(photoId, on);
    },
    [saver],
  );

  // "Selected only" keeps what was picked when it was switched on: an unticked photo stays until it is switched again.
  const [shownIds, setShownIds] = useState<Set<string> | null>(() => (open ? null : picked));
  const shown = shownIds ? photos.filter((p) => shownIds.has(p.id)) : photos;
  const filter = (on: boolean) => {
    setOnlyPicked(on);
    setShownIds(on ? new Set(pickedNow.current) : null);
  };

  const extra = extraPhotos(picked.size, limit);
  const picks = photos.filter((p) => picked.has(p.id));

  async function send() {
    await saver.flush();
    if (saver.pending())
      throw new Error('Your picks are not saved yet. Check your connection and try again.');
    try {
      await submitSelection(
        id,
        picks.map((p) => p.id),
        extraCost(picks.length, limit, extraPrice),
      );
    } catch (e) {
      const err = asError(e);
      if (err.status !== 409) throw err;
      return onChanged(
        err.code === 'GALLERIES_SUBMITTED'
          ? 'Your selection was already sent from another device.'
          : err.message,
      );
    }
    await onChanged('');
    window.scrollTo({ top: 0 });
  }

  const sentOn =
    gallery.submittedAt &&
    new Date(gallery.submittedAt).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'long',
      timeZone: 'Asia/Kolkata',
    });
  return (
    <>
      <p className="gl-intro" ref={intro} tabIndex={-1}>
        {open
          ? `Hello ${gallery.customerName}. Tap the heart on the photos you want. Your choice is saved as you go.`
          : `Hello ${gallery.customerName}. You sent your choice to the studio on ${sentOn}.`}
        {limit !== null && ` Your package includes ${count(limit)} photos.`}
        {open && limit !== null && extraPrice > 0 && ` Each extra one is ${formatINR(extraPrice)}.`}
        {!open &&
          gallery.charged > 0 &&
          ` ${formatINR(gallery.charged)} for extra photos is added to your booking balance.`}
        {!open && ' To change your choice, ask the studio to open it again.'}
      </p>

      <div className="gl-bar">
        <p className="gl-count">
          <strong>
            {limit === null ? `${count(picked.size)} selected` : `${count(picked.size)} of ${count(limit)}`}
          </strong>
          {extra > 0 && (
            <span>
              {count(extra)} extra
              {extraPrice > 0 && ` · ${formatINR(extraCost(picked.size, limit, extraPrice))}`}
            </span>
          )}
          {open && (
            <span className="gl-saved" data-state={saved}>
              {SAVE_TEXT[saved]}
            </span>
          )}
        </p>
        {/* only what needs saying aloud: a save that failed, and what extra photos cost */}
        {open && (
          <p className="sr-only" role="status">
            {saved === `retrying`
              ? `Your picks are not saved yet. Check your connection.`
              : extra > 0 && extraPrice > 0
                ? `${count(extra)} extra photos: ${formatINR(extraCost(picked.size, limit, extraPrice))}`
                : ``}
          </p>
        )}
        <label className="gl-only">
          <input type="checkbox" checked={onlyPicked} onChange={(e) => filter(e.target.checked)} />
          <span>Show selected only</span>
        </label>
        {open && (
          <button
            type="button"
            className="btn gl-submit"
            disabled={picked.size === 0}
            onClick={() => setSending(true)}
          >
            Send my selection
          </button>
        )}
      </div>

      {gallery.downloads && <Downloads gallery={gallery} picks={picks} />}

      {shown.length === 0 ? (
        <p>
          {photos.length === 0
            ? 'The studio has not added the photos yet. Please come back later.'
            : 'Nothing is selected yet.'}
        </p>
      ) : (
        <Grid
          gallery={gallery}
          photos={shown}
          picked={picked}
          onToggle={toggle}
          onOpen={setViewing}
          locked={!open}
        />
      )}
      {sending && (
        <SendDialog gallery={gallery} picks={picks} onSend={send} onClose={() => setSending(false)} />
      )}
      {viewing !== null && shown[viewing] && (
        <Lightbox
          gallery={gallery}
          photos={shown}
          index={viewing}
          picked={picked.has(shown[viewing]!.id)}
          locked={!open}
          onToggle={toggle}
          onMove={setViewing}
          onClose={() => setViewing(null)}
        />
      )}
    </>
  );
}
