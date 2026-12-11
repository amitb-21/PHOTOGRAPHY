import { formatDay } from '@studio/booking-core';
import { Link } from 'wouter';
import { api } from '../api';
import { useResource } from '../queries';

type Row = { id: string; code: string; customerName: string };
type Alerts = {
  cancelled: (Row & { deleteOn: string })[];
  delivered: (Row & { deliveredOn: string })[];
};
type Use = { used: number; total: number };

const gb = (bytes: number) => (bytes / 1e9).toLocaleString('en-IN', { maximumFractionDigits: 1 });

export const useStorage = () =>
  useResource(['galleries', 'storage'], () => api<Use>('GET', '/galleries/storage'));

/** How full the free storage is. */
export function StorageMeter({ used, total }: Use) {
  const share = used / total;
  return (
    <div className="a-storage">
      <p>
        <strong>{gb(used)} GB</strong> of {gb(total)} GB used
      </p>
      <meter aria-label="Storage used" min={0} max={total} high={total * 0.9} optimum={0} value={used} />
      {share >= 0.9 && (
        <p className="a-error">
          Storage is almost full, so new uploads are refused. Delete a finished photo gallery to make room.
        </p>
      )}
    </div>
  );
}

const who = (g: Row) => (
  <Link href={`/galleries/${g.id}`}>
    {g.customerName} · {g.code}
  </Link>
);

/** On the home screen: galleries about to be deleted or ready to be, and full storage. Nothing when all is well. */
export function GalleryAlerts() {
  const alerts = useResource(['galleries', 'alerts'], () => api<Alerts>('GET', '/galleries/alerts'));
  const storage = useStorage();
  const a = alerts.data;
  const full = storage.data && storage.data.used >= storage.data.total * 0.9;
  if (!full && !a?.cancelled.length && !a?.delivered.length) return null;
  return (
    <section className="a-panel" aria-label="Gallery reminders">
      {full && <StorageMeter {...storage.data!} />}
      {a?.cancelled.map((g) => (
        <p key={g.id}>
          <strong>Booking cancelled:</strong> {who(g)}. Its online photos are deleted on{' '}
          {formatDay(g.deleteOn)}.
        </p>
      ))}
      {a?.delivered.map((g) => (
        <p key={g.id}>
          <strong>Delivered over 30 days ago:</strong> {who(g)} ({formatDay(g.deliveredOn)}). Delete it when
          you are done.
        </p>
      ))}
    </section>
  );
}
