# events (API module)

A tiny in-process event bus. A module announces what happened (`booking.confirmed`); other modules react (email,
receipt, site rebuild). The announcing module does not know who listens, so modules never call each other directly.

## Public API (`index.ts`)

| Export                        | What it is                                                                                                                                                        |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createEventBus<E>(options?)` | A bus for any map of event names to payloads: `on(type, handler)` returns an unsubscribe function, `emit(type, payload)` resolves when every handler has finished |
| `createDomainBus(onError?)`   | The bus for this app's `DomainEvents`                                                                                                                             |
| `DomainEvents`                | `booking.confirmed`, `booking.cancelled`, `payment.verified`, `site.changed` (Phase 3 connects the listeners)                                                     |

## Behaviour

- Handlers run in the order they subscribed, all started together; `emit` waits for all of them.
- A handler that throws is passed to `onError` (default: `console.error`) and never reaches the code that emitted.
- A handler added during an `emit` waits for the next event.
- In a Worker, give the promise from `emit` to `ctx.waitUntil` so handlers finish after the response is sent.

## Dependencies

None. Tests: `bus.test.ts`.

## Config

None.

## Copy it into another project

Copy the folder to `src/modules/events`, edit `events.ts` to your own event names, and import only from `index.ts`.
