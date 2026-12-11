import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import { api } from '../api';
import { useResource } from '../queries';
import { Dialog, useFeedback } from '../ui';
import { GalleryForm } from './GalleryForm';

/** On a booking: open its photo gallery, or make one. */
export function GallerySection({ bookingId, status }: { bookingId: string; status: string }) {
  const { say } = useFeedback();
  const [, navigate] = useLocation();
  const [making, setMaking] = useState(false);
  const list = useResource(['galleries', bookingId], () =>
    api<{
      photosIncluded: number | null;
      items: { id: string; status: string; photos: number; selected: number }[];
    }>('GET', `/galleries?bookingId=${bookingId}`),
  );
  const live = list.data?.items.find((g) => g.status !== 'deleted');
  const allowed = status === 'confirmed' || status === 'completed';
  if (!live && !allowed) return null;

  return (
    <>
      <h2 className="a-subtitle">Photo gallery</h2>
      {live ? (
        <p>
          <Link href={`/galleries/${live.id}`}>Open the gallery</Link> · {live.photos} photos, {live.selected}{' '}
          picked{live.status === 'submitted' ? ', submitted' : ''}
        </p>
      ) : (
        <div className="a-row">
          <button
            type="button"
            className="btn btn--ghost"
            disabled={!list.data}
            onClick={() => setMaking(true)}
          >
            Create photo gallery
          </button>
        </div>
      )}
      {making && (
        <Dialog title="Create photo gallery" onClose={() => setMaking(false)}>
          <GalleryForm
            included={list.data?.photosIncluded ?? null}
            action="Create gallery"
            onCancel={() => setMaking(false)}
            onSave={async (v) => {
              const made = await api<{ id: string }>('POST', '/galleries', { bookingId, ...v });
              await list.reload();
              say('Gallery created.');
              navigate(`/galleries/${made.id}`);
            }}
          />
        </Dialog>
      )}
    </>
  );
}
