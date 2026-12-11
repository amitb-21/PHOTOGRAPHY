import { Link } from 'wouter';
import { api } from '../api';
import { useResource } from '../queries';
import { useFeedback } from '../ui';

export interface GallerySummary {
  id: string;
  bookingId: string;
  code: string;
  customerName: string;
  status: 'open' | 'submitted' | 'deleted';
  photos: number;
  selected: number;
  lockedUntil: number | null;
}

const until = (ms: number) =>
  new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** On one gallery: too many wrong PINs have stopped new entries. */
export function LockedAlert({
  id,
  lockedUntil,
  onUnlocked,
}: {
  id: string;
  lockedUntil: number | null;
  onUnlocked: () => Promise<unknown>;
}) {
  const { say, fail } = useFeedback();
  if (!lockedUntil) return null;
  return (
    <section className="a-panel" aria-label="Gallery locked">
      <h2 className="a-subtitle">Gallery locked</h2>
      <p>
        Too many wrong PINs were typed, so no one new can open it until {until(lockedUntil)}. A customer who
        is already in can carry on. If you did not expect this, change the PIN below: that also signs everyone
        out.
      </p>
      <div className="a-row">
        <button
          type="button"
          className="btn"
          onClick={async () => {
            try {
              await api('POST', `/galleries/${id}/unlock`);
              await onUnlocked();
              say('Unlocked.');
            } catch (err) {
              fail(err);
            }
          }}
        >
          Unlock now
        </button>
      </div>
    </section>
  );
}

/** On the home screen: any gallery that is locked, with the way to it. Nothing when none is. */
export function LockedGalleries() {
  const list = useResource(['galleries', 'locked'], () =>
    api<{ items: GallerySummary[] }>('GET', '/galleries?locked=1'),
  );
  if (!list.data?.items.length) return null;
  return (
    <section className="a-panel" aria-label="Locked galleries">
      {list.data.items.map((g) => (
        <p key={g.id}>
          <strong>Gallery locked:</strong>{' '}
          <Link href={`/galleries/${g.id}`}>
            {g.customerName} · {g.code}
          </Link>{' '}
          (too many wrong PINs)
        </p>
      ))}
    </section>
  );
}
