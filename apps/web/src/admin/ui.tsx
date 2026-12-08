import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, errorText } from './api';
import { siteMessage } from './lib/status';

// ---------------------------------------------------------------- notices and "when will the site change?"
type Notice = { text: string; tone: 'ok' | 'error' };
type Feedback = {
  say(text: string): void;
  fail(err: unknown): void;
  /** After a save. Pass false when nothing public changed (a draft). */
  saved(isPublic: boolean): Promise<void>;
  confirm(options: Confirm): Promise<boolean>;
};
type Confirm = { title: string; body: string; action: string };

const FeedbackContext = createContext<Feedback | null>(null);
export const useFeedback = () => useContext(FeedbackContext)!;

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [asking, setAsking] = useState<(Confirm & { resolve: (yes: boolean) => void }) | null>(null);

  const say = useCallback((text: string) => setNotice({ text, tone: 'ok' }), []);
  const fail = useCallback((err: unknown) => setNotice({ text: errorText(err), tone: 'error' }), []);
  const saved = useCallback(
    async (isPublic: boolean) => {
      if (!isPublic) return say("Saved as a draft. It isn't on the site yet.");
      say('Saved.');
      // A failed build trigger re-flags itself a moment after the save; wait before reading the state.
      await new Promise((r) => setTimeout(r, 1200));
      say(siteMessage(await api<{ pending: boolean }>('GET', '/rebuild').catch(() => null)));
    },
    [say],
  );
  // Confirmations leave by themselves; errors stay until dismissed.
  useEffect(() => {
    if (notice?.tone !== 'ok') return;
    const timer = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(timer);
  }, [notice]);
  const confirm = useCallback(
    (options: Confirm) => new Promise<boolean>((resolve) => setAsking({ ...options, resolve })),
    [],
  );
  const answer = (yes: boolean) => {
    asking?.resolve(yes);
    setAsking(null);
  };

  return (
    <FeedbackContext.Provider value={{ say, fail, saved, confirm }}>
      {children}
      <div className="a-notices">
        {/* The live regions exist before their text, so screen readers announce changes */}
        <div role="status">
          {notice?.tone === 'ok' && <NoticeBox notice={notice} onClose={() => setNotice(null)} />}
        </div>
        <div role="alert">
          {notice?.tone === 'error' && <NoticeBox notice={notice} onClose={() => setNotice(null)} />}
        </div>
      </div>
      {asking && (
        <Dialog title={asking.title} onClose={() => answer(false)}>
          <p>{asking.body}</p>
          <div className="a-row">
            {/* first control in the dialog, so it receives focus: Enter cannot delete by accident */}
            <button type="button" className="btn btn--ghost" onClick={() => answer(false)}>
              Cancel
            </button>
            <button type="button" className="btn a-danger" onClick={() => answer(true)}>
              {asking.action}
            </button>
          </div>
        </Dialog>
      )}
    </FeedbackContext.Provider>
  );
}

function NoticeBox({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  return (
    <div
      className={`a-notice a-notice--${notice.tone}`}
      data-time={new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
    >
      <span>{notice.text}</span>
      <button type="button" className="a-icon" aria-label="Dismiss message" onClick={onClose}>
        ×
      </button>
    </div>
  );
}

/** Native <dialog>: focus is trapped and Esc closes. A bottom sheet on phones. */
export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const d = ref.current!;
    const back = document.activeElement as HTMLElement | null;
    d.showModal();
    // A tap on the dimmed area closes it (Esc does the same from the keyboard).
    const outside = (e: MouseEvent) => e.target === d && close.current();
    d.addEventListener('click', outside);
    return () => {
      d.removeEventListener('click', outside);
      d.close();
      back?.focus?.();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="a-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="a-dialog__body">
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

// ---------------------------------------------------------------- forms
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) => ReactNode;
}) {
  const id = useId();
  const note = error || hint;
  return (
    <div className="a-field">
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        'aria-describedby': note ? `${id}-note` : undefined,
        'aria-invalid': error ? true : undefined,
      })}
      {note && (
        <p id={`${id}-note`} className={error ? 'a-error' : 'a-hint'}>
          {note}
        </p>
      )}
    </div>
  );
}

export function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="a-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function Submit({ busy, children, ghost }: { busy: boolean; children: ReactNode; ghost?: boolean }) {
  return (
    <button type="submit" className={ghost ? 'btn btn--ghost' : 'btn'} disabled={busy}>
      {busy ? 'Saving…' : children}
    </button>
  );
}

/** Typed text survives a reload or a trip to another app until it is saved. */
export function useDraft<T extends object>(key: string, initial: T) {
  const storage = `draft:${key}`;
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = sessionStorage.getItem(storage);
      return stored ? { ...initial, ...(JSON.parse(stored) as T) } : initial;
    } catch {
      return initial;
    }
  });
  const set = (patch: Partial<T>) =>
    setValue((old) => {
      const next = { ...old, ...patch };
      try {
        sessionStorage.setItem(storage, JSON.stringify(next));
      } catch {
        /* private mode: the draft just isn't kept */
      }
      return next;
    });
  const clear = (next?: T) => {
    sessionStorage.removeItem(storage);
    if (next) setValue(next);
  };
  return [value, set, clear] as const;
}

/** After a refused save, go to the first field at fault so its message is read out. */
export function useFocusError(errors: object) {
  useEffect(() => {
    document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors]);
}

// ---------------------------------------------------------------- loading
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const run = ++latest.current;
    try {
      const next = await load();
      if (run === latest.current) {
        setData(next);
        setError('');
      }
    } catch (err) {
      if (run === latest.current) setError(errorText(err));
    }
  }, deps);
  useEffect(() => void reload(), [reload]);
  return { data, error, reload, setData };
}

export function Loading({ error, onRetry }: { error: string; onRetry: () => void }) {
  if (!error)
    return (
      <p className="muted" role="status">
        Loading…
      </p>
    );
  return (
    <div role="alert">
      <p>{error}</p>
      <button type="button" className="btn btn--ghost" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

/** Page heading; takes focus on arrival so keyboard and screen-reader users know where they are. */
export function Title({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    document.title = `${ref.current?.textContent} — Studio admin`;
  }, [children]);
  return (
    <h1 ref={ref} tabIndex={-1} className="a-title">
      {children}
    </h1>
  );
}
