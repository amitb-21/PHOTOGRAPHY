import { formatINR } from '@studio/booking-core';
import { Link } from 'wouter';
import { api } from '../api';
import { useResource } from '../queries';
import { Loading, Title, useFeedback } from '../ui';
import { FolderUploader } from '../upload/FolderUploader';
import { StorageMeter, useStorage } from './GalleryAlerts';
import { GalleryFinish } from './GalleryFinish';
import { GalleryForm, type GallerySettings } from './GalleryForm';
import { LockedAlert, type GallerySummary } from './GalleryLocks';
import { GalleryShare } from './GalleryShare';
import { SelectionPanel } from './SelectionPanel';

type Gallery = GallerySummary &
  Omit<GallerySettings, 'pin'> & {
    pin: string | null;
    link: string;
    phone: string;
    customerEmail: string;
    submittedAt: string | null;
    extraCharged: number;
    bookingId: string;
    deliveryUrl: string | null;
    deliveredAt: string | null;
  };

export const GALLERY_STATUS = { open: 'Open', submitted: 'Submitted', deleted: 'Deleted' } as const;

export function Galleries() {
  const list = useResource(['galleries'], () => api<{ items: GallerySummary[] }>('GET', '/galleries'));
  const storage = useStorage();
  return (
    <>
      <Title>Photo galleries</Title>
      {storage.data && <StorageMeter {...storage.data} />}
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
  const { say, fail } = useFeedback();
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
      {g.status === 'submitted' && (
        <section className="a-panel" aria-label="Sent selection">
          <h2 className="a-subtitle">Selection received</h2>
          <p>
            {g.selected} photos, sent on{' '}
            {new Date(g.submittedAt!).toLocaleDateString('en-IN', {
              day: 'numeric',
              month: 'long',
              timeZone: 'Asia/Kolkata',
            })}
            .{g.extraCharged > 0 && ` ${formatINR(g.extraCharged)} for extra photos is on the booking.`}
          </p>
          <div className="a-row">
            <button
              type="button"
              className="btn btn--ghost"
              onClick={async () => {
                try {
                  await api('POST', `/galleries/${id}/reopen`);
                  await reload();
                  say('The customer can change the selection again.');
                } catch (err) {
                  fail(err);
                }
              }}
            >
              Reopen for changes
            </button>
          </div>
        </section>
      )}
      {g.selected > 0 && (
        <SelectionPanel
          id={id}
          customerName={g.customerName}
          code={g.code}
          thumbnails={g.status !== 'deleted'}
        />
      )}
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
      <GalleryFinish
        id={id}
        customerName={g.customerName}
        code={g.code}
        phone={g.phone}
        status={g.status}
        deliveryUrl={g.deliveryUrl}
        deliveredAt={g.deliveredAt}
        onChanged={reload}
      />
    </>
  );
}
