import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from './api';
import { $session } from './session';

const answer = (status: number, body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );
afterEach(() => vi.unstubAllGlobals());

describe('admin api', () => {
  it('returns the body of a good answer', async () => {
    answer(200, { ok: true });
    expect(await api('GET', '/x')).toEqual({ ok: true });
  });

  it('shows the sign-in screen when the session has ended (401 AUTH_UNAUTHORIZED)', async () => {
    answer(401, { error: { code: 'AUTH_UNAUTHORIZED', message: 'Sign in' } });
    $session.set({ email: 'owner@example.com' });
    await expect(api('GET', '/x')).rejects.toBeInstanceOf(ApiError);
    expect($session.get()).toBeNull();
  });

  it('does not sign out for other 401s (wrong password) or other errors', async () => {
    $session.set({ email: 'owner@example.com' });
    answer(401, { error: { code: 'AUTH_INVALID_CREDENTIALS', message: 'Wrong email or password' } });
    await expect(api('POST', '/auth/login', {})).rejects.toMatchObject({ code: 'AUTH_INVALID_CREDENTIALS' });
    answer(409, { error: { code: 'PORTFOLIO_SLUG_TAKEN', message: 'taken' } });
    await expect(api('POST', '/x', {})).rejects.toMatchObject({ status: 409 });
    expect($session.get()).toEqual({ email: 'owner@example.com' });
  });

  it('keeps the whole error response for details such as dates', async () => {
    answer(409, { error: { code: 'PACKAGES_CAPACITY_BELOW_BOOKED', message: 'm' }, dates: ['2027-01-01'] });
    await expect(api('PUT', '/teams/1', {})).rejects.toMatchObject({ data: { dates: ['2027-01-01'] } });
  });

  it('reports no connection as offline', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('x'))),
    );
    await expect(api('GET', '/x')).rejects.toMatchObject({ status: 0, code: 'offline' });
  });
});
