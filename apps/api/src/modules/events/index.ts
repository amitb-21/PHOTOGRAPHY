// events: a tiny in-process event bus so modules do not call each other directly. See README.md.
export { createEventBus, type EventBus, type Handler, type BusOptions } from './bus';
export { createDomainBus, type DomainEvents } from './events';
