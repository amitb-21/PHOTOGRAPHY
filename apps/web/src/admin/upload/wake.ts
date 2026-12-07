/**
 * Keeps a phone's screen on while photos are going up (a locked phone pauses the upload).
 * The browser drops a wake lock whenever the page is hidden, so it is taken again on return.
 */
export interface Sentinel {
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
}

export function createWakeKeeper(env: { request?: () => Promise<Sentinel>; visible: () => boolean }) {
  let wanted = false;
  let held: Sentinel | null = null;
  let asking = false;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  async function acquire() {
    if (!wanted || held || asking || !env.request || !env.visible()) return;
    asking = true;
    try {
      const lock = await env.request();
      if (!wanted) return void lock.release(); // the uploads ended while we were asking
      held = lock;
      lock.addEventListener('release', () => {
        if (held !== lock) return;
        held = null;
        emit();
      });
    } catch {
      /* refused (battery saver, for example): the reminder shows instead */
    } finally {
      asking = false;
      emit();
    }
  }

  return {
    /** Call with true while any upload is running. */
    set(busy: boolean) {
      if (busy === wanted) return;
      wanted = busy;
      if (busy) void acquire();
      else {
        const lock = held;
        held = null;
        void lock?.release();
      }
      emit();
    },
    visibilityChanged: () => void acquire(),
    /** True when uploads are running and nothing is keeping the screen on: ask the owner to. */
    needsReminder: () => wanted && !held && !asking,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export const REMINDER = 'Keep this screen on until uploads finish';
