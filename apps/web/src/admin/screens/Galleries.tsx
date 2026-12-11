import { Link } from 'wouter';
import { api } from '../api';
import { useResource } from '../queries';
import { Loading, Title, useFeedback } from '../ui';
import { FolderUploader } from '../upload/FolderUploader';
import { GalleryForm, type GallerySettings } from './GalleryForm';
import { LockedAlert, type GallerySummary } from './GalleryLocks';
import { GalleryShare } from './GalleryShare';

type Gallery = GallerySummary &
  Omit<GallerySettings, 'pin'> & { pin: string | null; link: string; phone: string; customerEmail: string };

export const GALLERY_STATUS = { open: 'Open', submitted: 'Submitted', deleted: 'Deleted' } as const;

export function Galleries() {
  const list = useResource(['galleries'], () => api<{ items: GallerySummary[] }>('GET', '/galleries'));
  return (
    <>
      <Title>Photo galleries</Title>
      {!list.data ? (
        <Loading error={list.error} onRetry={list.reload} />
      ) : list.data.items.length === 0 ? (
        <p className="muted">No galleries yet. Open a confirmed booking and choose “Create photo gallery”.</p>
      ) : (
        <ul className="a-list" aria-label="Galleries">
          {list.data.items.map((g) => (
            <li key={g.id}>
              <Link className="a-item" href={`/galleries/${g.id}`}>
                <strong>
                  {g.customerName} · {g.code}
                </strong>
                <span className="muted">
                  {GALLERY_STATUS[g.status]} · {g.photos} photos, {g.selected} picked
                  {g.lockedUntil ? ' · Locked' : ''}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function GalleryScreen({ id }: { id: string }) {
  const { say } = useFeedback();
  const {
    data: g,
    error,
    reload,
  } = useResource(['gallery', id], () => api<Gallery>('GET', `/galleries/${id}`));
  if (!g) return <Loading error={error} onRetry={reload} />;
  return (
    <>
      <Title>{g.customerName}</Title>
      <p className="muted">
        <Link href={`/bookings/${g.bookingId}`}>← Booking {g.code}</Link>
      </p>
      <p>
        <strong>{GALLERY_STATUS[g.status]}</strong> · {g.photos} photos, {g.selected} picked
      </p>
      <LockedAlert id={id} lockedUntil={g.lockedUntil} onUnlocked={reload} />
      {g.status !== 'deleted' && (
        <>
          <h2 className="a-subtitle">Photos</h2>
          <FolderUploader galleryId={id} onProgress={reload} />

          <h2 className="a-subtitle">Send to the customer</h2>
          <GalleryShare {...g} />

          <h2 className="a-subtitle">Settings</h2>
          {g.pin === null && (
            <p className="a-error">The old PIN can no longer be read. Save to set the one below.</p>
          )}
          <GalleryForm
            start={{ ...g, pin: g.pin ?? '' }}
            action="Save settings"
            onSave={async (v) => {
              await api('PUT', `/galleries/${id}`, v);
              await reload();
              say('Saved.');
            }}
          />
        </>
      )}
    </>
  );
}
