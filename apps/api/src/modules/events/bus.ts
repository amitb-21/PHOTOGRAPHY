/**
 * A small in-process event bus: a module announces what happened ("booking.confirmed") and other modules react
 * (send email, make the receipt, ask for a site rebuild) without the announcing module knowing they exist.
 * Handlers run after the announcement, a failing handler never breaks the announcer, and `emit` returns a promise
 * so a Worker can hand it to `ctx.waitUntil`.
 */

export type Handler<P> = (payload: P) => void | Promise<void>;

export interface BusOptions {
  /** Called when a handler throws or rejects. The emitter never sees the error. */
  onError?: (type: string, error: unknown) => void;
}

export function createEventBus<E extends object>(options: BusOptions = {}) {
  const handlers = new Map<keyof E, Set<Handler<never>>>();
  const onError =
    options.onError ?? ((type, error) => console.error(`event handler for "${type}" failed:`, error));

  return {
    /** Listens for one kind of event. Returns a function that stops listening. */
    on<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void {
      const set = handlers.get(type) ?? new Set();
      set.add(handler as Handler<never>);
      handlers.set(type, set);
      return () => void set.delete(handler as Handler<never>);
    },
    /** Tells every listener, in the order they subscribed, and resolves when all have finished. */
    async emit<K extends keyof E>(type: K, payload: E[K]): Promise<void> {
      const now = [...(handlers.get(type) ?? [])] as Handler<E[K]>[]; // a listener added during emit waits for the next one
      await Promise.all(
        now.map(async (handler) => {
          try {
            await handler(payload);
          } catch (error) {
            onError(String(type), error);
          }
        }),
      );
    },
  };
}

export type EventBus<E extends object> = ReturnType<typeof createEventBus<E>>;
