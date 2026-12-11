import { describe, expect, it, vi } from 'vitest';
import { createFolderQueue, timeLeft, type FolderDeps } from './folderQueue';
import { PermanentError } from './queue';

const files = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ path: `d/IMG_${i}.jpg`, file: { name: `IMG_${i}.jpg` } as File }));

const photo = { width: 10, height: 10, preview: new Blob(), thumb: new Blob() };

/** A pretend server that remembers what it has, like the real one. */
function server(extra: Partial<FolderDeps> = {}) {
  const have = new Set<string>();
  const ids = new Map<string, string>();
  const calls = { slots: 0, send: 0 };
  let busy = 0;
  let most = 0;
  let clock = 0;
  const deps: FolderDeps = {
    async slots(_g, paths) {
      calls.slots++;
      expect(paths.length).toBeLessThanOrEqual(100);
      return paths.map((path) => {
        const id = path.toLowerCase();
        ids.set(id, path);
        return { path, id, uploaded: have.has(id) };
      });
    },
    prepare: async () => photo,
    async send(_g, id) {
      most = Math.max(most, ++busy);
      await Promise.resolve();
      busy--;
      calls.send++;
      clock += 1000;
      have.add(id);
    },
    now: () => clock,
    wait: async () => {},
    ...extra,
  };
  return { deps, have, calls, most: () => most };
}

describe('uploading a folder', () => {
  it('asks in batches and sends at most three at once', async () => {
    const s = server();
    const q = createFolderQueue(s.deps);
    await q.start('g', files(250), 'Studio');
    expect(s.calls).toEqual({ slots: 3, send: 250 });
    expect(s.most()).toBe(3);
    expect(q.getSnapshot()).toMatchObject({ running: false, total: 250, done: 250, already: 0, failed: [] });
  });

  it('resumes: what is already there is skipped, and names differing only in capitals count once', async () => {
    const s = server();
    await createFolderQueue(s.deps).start('g', files(40), 'Studio');
    // a new tab: a new queue, the same folder
    const again = createFolderQueue(s.deps);
    const more = [...files(50), { path: 'D/img_1.JPG', file: {} as File }];
    await again.start('g', more, 'Studio');
    expect(s.calls.send).toBe(50);
    expect(again.getSnapshot()).toMatchObject({ total: 50, done: 50, already: 40 });
  });

  it('tries a dropped connection again, and lists what still fails', async () => {
    const tries = new Map<string, number>();
    const s = server();
    const send = s.deps.send;
    let broken = true;
    s.deps.send = async (g, id, p, signal) => {
      const n = (tries.get(id) ?? 0) + 1;
      tries.set(id, n);
      if (id === 'd/img_1.jpg' && n < 3) throw new Error('No connection');
      if (id === 'd/img_2.jpg' && broken) throw new Error('No connection');
      return send(g, id, p, signal);
    };
    const q = createFolderQueue(s.deps);
    await q.start('g', files(5), '');
    expect(tries.get('d/img_1.jpg')).toBe(3);
    expect(q.getSnapshot().done).toBe(4);
    expect(q.getSnapshot().failed).toEqual([{ path: 'd/IMG_2.jpg', error: 'No connection' }]);
    broken = false;
    await q.retry();
    expect(q.getSnapshot()).toMatchObject({ done: 5, already: 4, failed: [] });
  });

  it('does not retry a file that cannot be read', async () => {
    let prepared = 0;
    const s = server({
      prepare: async () => {
        prepared++;
        throw new PermanentError('Not a photo');
      },
    });
    const q = createFolderQueue(s.deps);
    await q.start('g', files(1), '');
    expect(prepared).toBe(1);
    expect(q.getSnapshot().failed).toHaveLength(1);
  });

  it('says why it stopped when the server cannot be asked', async () => {
    const q = createFolderQueue(
      server({
        slots: async () => {
          throw new Error('No connection');
        },
      }).deps,
    );
    await q.start('g', files(3), '');
    expect(q.getSnapshot()).toMatchObject({ running: false, stopped: 'No connection', done: 0 });
  });

  it('can be stopped, and refuses a second upload while one runs', async () => {
    const s = server();
    const q = createFolderQueue(s.deps);
    const send = s.deps.send;
    s.deps.send = async (g, id, p, signal) => {
      if (s.calls.send >= 5) q.stop();
      return send(g, id, p, signal);
    };
    const run = q.start('g', files(60), '');
    await expect(q.start('h', files(1), '')).rejects.toThrow('already running');
    await run;
    expect(s.calls.send).toBeLessThan(10);
    expect(q.getSnapshot()).toMatchObject({ running: false, stopped: 'You stopped the upload.' });
  });

  it('a stopped upload that answers late does not touch the next one', async () => {
    const s = server();
    const ask = s.deps.slots;
    let late!: () => void;
    let first = true;
    s.deps.slots = async (g, paths, signal) => {
      if (first) {
        first = false;
        await new Promise<void>((resolve) => (late = resolve));
        return paths.map((path) => ({ path, id: path, uploaded: true }));
      }
      return ask(g, paths, signal);
    };
    const q = createFolderQueue(s.deps);
    const old = q.start('g', files(30), '');
    q.stop();
    await q.start('h', files(2), '');
    late(); // the stopped upload's question is answered now
    await old;
    expect(q.getSnapshot()).toMatchObject({ galleryId: 'h', total: 2, done: 2, already: 0 });
  });

  it('a photo that finishes after a stop is not counted into the next upload', async () => {
    const s = server();
    let late!: () => void;
    const send = s.deps.send;
    let held = false;
    s.deps.send = (g, ...rest) => {
      if (g === 'g' && !held) {
        held = true;
        return new Promise<void>((resolve) => (late = resolve));
      }
      return send(g, ...rest);
    };
    const q = createFolderQueue({ ...s.deps, concurrency: 1 });
    const old = q.start('g', files(3), '');
    await vi.waitFor(() => expect(held).toBe(true));
    q.stop();
    await q.start('h', files(2), '');
    late();
    await old;
    expect(q.getSnapshot()).toMatchObject({ galleryId: 'h', total: 2, done: 2 });
  });

  it('estimates the time left from how fast it is going', async () => {
    const s = server();
    const q = createFolderQueue({ ...s.deps, concurrency: 1 });
    const seen: number[] = [];
    q.subscribe(() => {
      const left = q.getSnapshot().secondsLeft;
      if (left !== null) seen.push(left);
    });
    await q.start('g', files(10), '');
    expect(seen[0]).toBe(9); // a second a photo, nine to go
    expect(timeLeft(null)).toBe('');
    expect(timeLeft(30)).toBe('less than a minute left');
    expect(timeLeft(370)).toBe('about 6 minutes left');
    expect(timeLeft(3 * 3600)).toBe('about 3 hours left');
  });
});
