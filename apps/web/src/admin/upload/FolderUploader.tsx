import { droppedFiles, photoFiles, pickedFiles, timeLeft, type FolderFile } from '@studio/media';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useSite } from '../media';
import { useFeedback } from '../ui';
import { folderUpload } from './gallery';

const count = (n: number) => n.toLocaleString('en-IN');

/** Choose or drop the shoot's folder. `onProgress` runs when the upload finishes or stops. */
export function FolderUploader({ galleryId, onProgress }: { galleryId: string; onProgress: () => void }) {
  const { fail } = useFeedback();
  const site = useSite();
  const state = useSyncExternalStore(folderUpload.subscribe, folderUpload.getSnapshot);
  const here = state.galleryId === galleryId;
  const busyElsewhere = state.running && !here;
  const [over, setOver] = useState(false);
  const [others, setOthers] = useState(0);

  useEffect(() => {
    if (here && !state.running) onProgress();
  }, [here, state.running]);

  // a folder dropped beside the box must not make the browser open it and leave the page
  useEffect(() => {
    const keep = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    window.addEventListener('dragover', keep);
    window.addEventListener('drop', keep);
    return () => {
      window.removeEventListener('dragover', keep);
      window.removeEventListener('drop', keep);
    };
  }, []);

  function begin(entries: FolderFile[]) {
    const { photos, others } = photoFiles(entries);
    if (!photos.length) return fail(new Error('No photos were found there'));
    setOthers(others);
    folderUpload.start(galleryId, photos, site!.studioName).catch(fail);
  }

  const idle = !state.running && site !== null;
  return (
    <div className="a-uploader">
      <div
        className="a-drop"
        data-over={over || undefined}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(idle);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (idle) droppedFiles(e.dataTransfer.items).then(begin, fail);
        }}
      >
        <label className={`btn a-file${idle ? '' : ' a-off'}`}>
          Choose the folder of photos
          <input
            type="file"
            className="sr-only"
            multiple
            disabled={!idle}
            {...{ webkitdirectory: '' }}
            onChange={(e) => {
              const entries = pickedFiles(e.target.files ?? []);
              e.target.value = '';
              if (entries.length) begin(entries);
            }}
          />
        </label>
        <p className="a-hint">
          Or drag the folder here. Smaller watermarked copies are uploaded; your originals stay on this
          computer. If the upload stops, choose the same folder again and it carries on.
        </p>
        <p className="a-hint">For large uploads, use Chrome or the Choose folder button.</p>
      </div>
      {busyElsewhere && <p className="a-hint">Another gallery is uploading. Wait for it to finish.</p>}
      {here && state.total > 0 && (
        <div className="a-progress">
          {/* heard at the start and the end, not once for every photo */}
          <p className="sr-only" role="status">
            {state.running
              ? `Uploading ${count(state.total)} photos`
              : `${count(state.done)} of ${count(state.total)} in the gallery. ${state.stopped ?? ``}${state.failed.length ? `${count(state.failed.length)} did not upload.` : ``}`}
          </p>
          <p>
            {state.running ? 'Uploading: ' : ''}
            {count(state.done)} of {count(state.total)}
            {state.running ? '' : ' in the gallery'}
            {state.secondsLeft !== null ? ` · ${timeLeft(state.secondsLeft)}` : ''}
          </p>
          <progress aria-label="Upload progress" max={state.total} value={state.done} />
          {state.already > 0 && <p className="a-hint">{count(state.already)} were already uploaded.</p>}
          {others > 0 && <p className="a-hint">{count(others)} other files (not photos) were left out.</p>}
          {state.running && <p className="a-hint">Keep this tab open.</p>}
          {state.stopped && <p className="a-error">{state.stopped}</p>}
          {state.failed.length > 0 && (
            <>
              <p className="a-error">{count(state.failed.length)} did not upload:</p>
              <ul>
                {state.failed.slice(0, 20).map((f) => (
                  <li key={f.path}>
                    <span>{f.path}</span>
                    <span className="a-hint">{f.error}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="a-row">
            {state.running ? (
              <button type="button" className="btn btn--ghost" onClick={() => folderUpload.stop()}>
                Stop
              </button>
            ) : (
              (state.stopped || state.failed.length > 0) && (
                <button type="button" className="btn" onClick={() => folderUpload.retry().catch(fail)}>
                  Try the rest again
                </button>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}
