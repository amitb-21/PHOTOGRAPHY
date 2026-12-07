import { describe, expect, it, vi } from 'vitest';
import { createWakeKeeper, type Sentinel } from './wake';

const settle = () => new Promise((r) => setTimeout(r, 0));

function fakeScreen() {
  const locks: (Sentinel & { released: boolean; drop(): void })[] = [];
  const request = vi.fn(async () => {
    let onRelease = () => {};
    const lock = {
      released: false,
      release: async () => lock.drop(),
      addEventListener: (_: 'release', cb: () => void) => void (onRelease = cb),
      drop: () => {
        lock.released = true;
        onRelease();
      },
    };
    locks.push(lock);
    return lock;
  });
  return { request, locks };
}

describe('screen wake lock', () => {
  it('holds one lock while uploading and releases it afterwards', async () => {
    const screen = fakeScreen();
    const keeper = createWakeKeeper({ request: screen.request, visible: () => true });
    keeper.set(true);
    keeper.set(true);
    await settle();
    expect(screen.request).toHaveBeenCalledTimes(1);
    expect(keeper.needsReminder()).toBe(false);
    keeper.set(false); // finished or cancelled
    expect(screen.locks[0]!.released).toBe(true);
    expect(keeper.needsReminder()).toBe(false);
  });

  it('takes the lock again when the page comes back mid-upload', async () => {
    const screen = fakeScreen();
    let visible = true;
    const keeper = createWakeKeeper({ request: screen.request, visible: () => visible });
    keeper.set(true);
    await settle();
    visible = false;
    screen.locks[0]!.drop(); // what browsers do when the page is hidden
    keeper.visibilityChanged();
    await settle();
    expect(screen.request).toHaveBeenCalledTimes(1);
    visible = true;
    keeper.visibilityChanged();
    await settle();
    expect(screen.request).toHaveBeenCalledTimes(2);
    expect(keeper.needsReminder()).toBe(false);
  });

  it('does not take a lock on return once uploads are done', async () => {
    const screen = fakeScreen();
    const keeper = createWakeKeeper({ request: screen.request, visible: () => true });
    keeper.set(true);
    keeper.set(false); // ends before the request resolves
    await settle();
    expect(screen.locks[0]!.released).toBe(true);
    keeper.visibilityChanged();
    await settle();
    expect(screen.request).toHaveBeenCalledTimes(1);
  });

  it('asks the owner when the browser cannot or will not hold the screen', async () => {
    const none = createWakeKeeper({ visible: () => true });
    none.set(true);
    expect(none.needsReminder()).toBe(true);
    none.set(false);
    expect(none.needsReminder()).toBe(false);

    const refused = createWakeKeeper({ request: () => Promise.reject(new Error('no')), visible: () => true });
    refused.set(true);
    await settle();
    expect(refused.needsReminder()).toBe(true);
  });
});
