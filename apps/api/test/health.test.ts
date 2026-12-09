import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';

describe('health', () => {
  it('GET /api/health is ok', async () => {
    const res = await createApp().fetch(new Request('http://localhost/api/health'), env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
  it('unknown routes return the standard error body', async () => {
    const res = await createApp().fetch(new Request('http://localhost/api/nope'), env);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: 'COMMON_NOT_FOUND', message: 'Not found' } });
  });
});
