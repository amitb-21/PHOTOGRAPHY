import { useState, useSyncExternalStore } from 'react';
import { useSite } from '../media';
import { Check } from '../ui';
import { screenAwake, uploads } from './browser';
import { ACCEPT } from './image';
import { isActive, overallProgress, type UploadItem } from './queue';
import { REMINDER } from './wake';

const STATUS: Record<UploadItem['status'], string> = {
  queued: 'Waiting',
  preparing: 'Preparing',
  uploading: 'Uploading',
  saving: 'Saving',
  done: 'Done',
  failed: 'Not added',
  cancelled: 'Cancelled',
};
const MARK = 'watermark';

/** Pick photos and watch them go up. `storyId` null is the about-page photo. */
export function Uploader({ storyId, single }: { storyId: string | null; single?: boolean }) {
  const site = useSite();
  const all = useSyncExternalStore(uploads.subscribe, uploads.getSnapshot);
  const items = all.filter((i) => i.storyId === storyId);
  const active = items.some(isActive);
  const remind = useSyncExternalStore(screenAwake.subscribe, screenAwake.needsReminder);
  const { done, total, fraction } = overallProgress(items);
  const failed = items.filter((i) => i.status === 'failed').length;
  const [watermark, setWatermark] = useState(() => localStorage.getItem(MARK) === '1');

  return (
    <div className="a-uploader">
      <label className="btn a-wide a-file">
        {single ? 'Choose a photo' : 'Add photos'}
        <input
          type="file"
          accept={ACCEPT}
          multiple={!single}
          className="sr-only"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = ''; // so the same file can be chosen again
            if (files.length)
              uploads.add(files, storyId, watermark && !single ? (site?.studioName ?? '') : '');
          }}
        />
      </label>
      {!single && (
        <Check
          label="Write the studio name on new photos"
          checked={watermark}
          onChange={(on) => {
            setWatermark(on);
            localStorage.setItem(MARK, on ? '1' : '0');
          }}
        />
      )}
      {items.length > 0 && (
        <div className="a-progress">
          <p role="status">
            {active
              ? `Adding photos: ${done} of ${total} done. Keep this page open.`
              : `${done} added${failed ? `, ${failed} not added` : ''}.`}
            {active && remind && <strong className="a-remind">{REMINDER}.</strong>}
          </p>
          {active && <progress aria-label="All photos" max={1} value={fraction} />}
          <ul>
            {items
              .filter((i) => i.status !== 'done')
              .map((item) => (
                <li key={item.key}>
                  <span className="a-progress__name">{item.name}</span>
                  <span className={item.status === 'failed' ? 'a-error' : 'muted'}>
                    {item.error ?? STATUS[item.status]}
                  </span>
                  {isActive(item) && <progress aria-label={item.name} max={1} value={item.progress} />}
                  {isActive(item) && item.status !== 'saving' && (
                    <button
                      type="button"
                      className="a-small"
                      aria-label={`Cancel ${item.name}`}
                      onClick={() => uploads.cancel(item.key)}
                    >
                      Cancel
                    </button>
                  )}
                  {item.status === 'failed' && item.retryable && (
                    <button
                      type="button"
                      className="a-small"
                      aria-label={`Try ${item.name} again`}
                      onClick={() => uploads.retry(item.key)}
                    >
                      Try again
                    </button>
                  )}
                </li>
              ))}
          </ul>
          <div className="a-row">
            {active ? (
              <button type="button" className="btn btn--ghost" onClick={uploads.cancelAll}>
                Cancel all
              </button>
            ) : (
              <button type="button" className="a-link" onClick={uploads.clearFinished}>
                Clear this list
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
