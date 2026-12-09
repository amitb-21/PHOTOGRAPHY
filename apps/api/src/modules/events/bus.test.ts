import { describe, expect, it, vi } from 'vitest';
import { createDomainBus, createEventBus } from './index';

type E = { ping: { n: number }; pong: string };

describe('event bus', () => {
  it('tells every listener of that event, in the order they subscribed', async () => {
    const bus = createEventBus<E>();
    const seen: string[] = [];
    bus.on('ping', () => void seen.push('first'));
    bus.on('ping', async () => {
      await Promise.resolve();
      seen.push('second');
    });
    await bus.emit('ping', { n: 1 });
    expect(seen).toEqual(['first', 'second']);
  });

  it('passes the payload and keeps events apart', async () => {
    const bus = createEventBus<E>();
    const ping = vi.fn();
    const pong = vi.fn();
    bus.on('ping', ping);
    bus.on('pong', pong);
    await bus.emit('ping', { n: 7 });
    expect(ping).toHaveBeenCalledWith({ n: 7 });
    expect(pong).not.toHaveBeenCalled();
  });

  it('is fine with nobody listening', async () => {
    await expect(createEventBus<E>().emit('pong', 'x')).resolves.toBeUndefined();
  });

  it('a failing listener is reported, does not stop the others, and never reaches the emitter', async () => {
    const onError = vi.fn();
    const bus = createEventBus<E>({ onError });
    const after = vi.fn();
    bus.on('ping', () => {
      throw new Error('sync boom');
    });
    bus.on('ping', async () => {
      throw new Error('async boom');
    });
    bus.on('ping', after);
    await expect(bus.emit('ping', { n: 1 })).resolves.toBeUndefined();
    expect(after).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenCalledWith('ping', expect.objectContaining({ message: 'sync boom' }));
  });

  it('emit resolves only after the slow listeners finish', async () => {
    const bus = createEventBus<E>();
    let done = false;
    bus.on('pong', async () => {
      await new Promise((r) => setTimeout(r, 10));
      done = true;
    });
    await bus.emit('pong', 'x');
    expect(done).toBe(true);
  });

  it('stops listening when the returned function is called', async () => {
    const bus = createEventBus<E>();
    const fn = vi.fn();
    const off = bus.on('ping', fn);
    await bus.emit('ping', { n: 1 });
    off();
    await bus.emit('ping', { n: 2 });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('a listener added while an event is being delivered waits for the next one', async () => {
    const bus = createEventBus<E>();
    const late = vi.fn();
    bus.on('ping', () => void bus.on('ping', late));
    await bus.emit('ping', { n: 1 });
    expect(late).not.toHaveBeenCalled();
    await bus.emit('ping', { n: 2 });
    expect(late).toHaveBeenCalledTimes(1);
  });

  it('the app bus carries the booking events (e.g. booking.confirmed reaches email, receipt and rebuild listeners)', async () => {
    const bus = createDomainBus();
    const calls: string[] = [];
    bus.on('booking.confirmed', ({ bookingId }) => void calls.push(`email ${bookingId}`));
    bus.on('booking.confirmed', ({ bookingId }) => void calls.push(`receipt ${bookingId}`));
    bus.on('booking.confirmed', () => bus.emit('site.changed', { reason: 'dates taken' }));
    bus.on('site.changed', ({ reason }) => void calls.push(`rebuild: ${reason}`));
    await bus.emit('booking.confirmed', { bookingId: 'b1' });
    expect(calls).toEqual(['email b1', 'receipt b1', 'rebuild: dates taken']);
  });
});
