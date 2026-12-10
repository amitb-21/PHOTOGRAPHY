import { describe, expect, it, vi } from 'vitest';
import { createUploadQueue, overallProgress, PermanentError, type UploadDeps } from './queue';
import { fitLongEdge, MESSAGES, photoKind } from './image';

const file = (name: string, type = 'image/jpeg') => new File(['x'], name, { type });
const prepared = {
  width: 2048,
  height: 1365,
  files: [640, 960, 1280, 2048].map((size) => ({ size, blob: new Blob(['abc']) })),
};
const settle = () => new Promise((r) => setTimeout(r, 0));

function deps(over: Partial<UploadDeps> = {}) {
  let n = 0;
  return {
    prepare: vi.fn(async () => prepared),
    createSlot: vi.fn(async () => `slot${++n}`),
    put: vi.fn(async () => {}),
    complete: vi.fn(async () => {}),
    ...over,
  } satisfies UploadDeps;
}

describe('upload queue', () => {
  it('uploads every size of each photo and reports each saved photo', async () => {
    const prepare = vi.fn<UploadDeps['prepare']>(async () => prepared);
    const d = deps({ prepare });
    const q = createUploadQueue(d);
    const saved = vi.fn();
    q.onSaved(saved);
    q.add([file('a.jpg'), file('b.png', 'image/png')], 'story1', 'Studio');
    await settle();
    expect(q.getSnapshot().map((i) => i.status)).toEqual(['done', 'done']);
    expect(d.put).toHaveBeenCalledTimes(8);
    expect(prepare.mock.calls[0]?.[1]).toBe('Studio');
    expect(saved.mock.calls).toEqual([
      ['story1', { id: 'slot1', width: prepared.width, height: prepared.height }],
      ['story1', { id: 'slot2', width: prepared.width, height: prepared.height }],
    ]);
    expect(overallProgress(q.getSnapshot())).toEqual({ done: 2, total: 2, fraction: 1 });
  });

  it('prepares one photo at a time', async () => {
    let open = 0;
    let most = 0;
    const d = deps({
      prepare: vi.fn(async () => {
        most = Math.max(most, ++open);
        await settle();
        return prepared;
      }),
      complete: vi.fn(async () => void open--),
    });
    const q = createUploadQueue(d);
    q.add([file('a.jpg'), file('b.jpg'), file('c.jpg')], null);
    await vi.waitFor(() => expect(q.getSnapshot().every((i) => i.status === 'done')).toBe(true));
    expect(most).toBe(1);
  });

  it('retries a dropped upload once, then fails; a manual retry reuses the slot', async () => {
    let broken = true;
    const d = deps({
      put: vi.fn(async () => {
        if (broken) throw new Error('No connection');
      }),
    });
    const q = createUploadQueue(d);
    q.add([file('a.jpg')], 's');
    await settle();
    expect(q.getSnapshot()[0]).toMatchObject({ status: 'failed', error: 'No connection', retryable: true });
    expect(d.put).toHaveBeenCalledTimes(8);
    broken = false;
    q.retry(q.getSnapshot()[0]!.key);
    await settle();
    expect(q.getSnapshot()[0]!.status).toBe('done');
    expect(d.createSlot).toHaveBeenCalledTimes(1);
  });

  it('rejects other file types and unreadable formats without a retry button', async () => {
    const d = deps({ prepare: vi.fn(async () => Promise.reject(new PermanentError(MESSAGES.heic))) });
    const q = createUploadQueue(d);
    q.add([file('notes.pdf', 'application/pdf'), file('IMG_1.HEIC', '')], 's');
    await settle();
    expect(q.getSnapshot()[0]).toMatchObject({
      status: 'failed',
      error: MESSAGES.wrongType,
      retryable: false,
    });
    expect(q.getSnapshot()[1]).toMatchObject({ status: 'failed', error: MESSAGES.heic, retryable: false });
    expect(d.createSlot).not.toHaveBeenCalled();
  });

  it('cancel stops the current photo, skips the rest and registers nothing', async () => {
    let release!: () => void;
    const d = deps({
      put: vi.fn(
        (_b, _s, _blob, signal: AbortSignal) =>
          new Promise<void>((resolve, reject) => {
            release = resolve;
            signal.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      ),
    });
    const q = createUploadQueue(d);
    q.add([file('a.jpg'), file('b.jpg')], 's');
    await settle();
    q.cancelAll();
    release();
    await settle();
    expect(q.getSnapshot().map((i) => i.status)).toEqual(['cancelled', 'cancelled']);
    expect(d.complete).not.toHaveBeenCalled();
    expect(d.prepare).toHaveBeenCalledTimes(1);
    expect(overallProgress(q.getSnapshot()).total).toBe(0);
  });
});

describe('image helpers', () => {
  it('fits the long edge and never enlarges', () => {
    expect(fitLongEdge(6000, 4000, 2048)).toEqual({ width: 2048, height: 1365 });
    expect(fitLongEdge(3000, 4000, 640)).toEqual({ width: 480, height: 640 });
    expect(fitLongEdge(500, 300, 640)).toEqual({ width: 500, height: 300 });
  });
  it('recognises phone files by type or name', () => {
    expect(photoKind({ name: 'IMG_1.HEIC', type: '' })).toBe('heic');
    expect(photoKind({ name: 'x', type: 'image/webp' })).toBe('webp');
    expect(photoKind({ name: 'a.JPG', type: '' })).toBe('jpeg');
    expect(photoKind({ name: 'a.gif', type: 'image/gif' })).toBeNull();
  });
});
