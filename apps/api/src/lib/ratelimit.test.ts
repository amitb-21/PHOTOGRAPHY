import { afterEach, describe, expect, it, vi } from 'vitest';
import wrangler from '../../wrangler.toml?raw';
import type { Env } from '../env';
import { LIMITS, bindingName, limiterFor, type LimitGroup } from './ratelimit';

const groups = Object.keys(LIMITS) as LimitGroup[];
const fake = (success: boolean) => {
  const keys: string[] = [];
  const binding = { limit: async ({ key }: { key: string }) => (keys.push(key), { success }) };
  return { keys, binding: binding as RateLimit };
};

/** The `[[env.production.ratelimits]]` blocks as wrangler.toml declares them. */
const declared = wrangler
  .split('[[env.production.ratelimits]]')
  .slice(1)
  .map((block) => ({
    name: /name = "([^"]+)"/.exec(block)?.[1],
    namespace: /namespace_id = "(\d+)"/.exec(block)?.[1],
    limit: Number(/limit = (\d+)/.exec(block)?.[1]),
    period: Number(/period = (\d+)/.exec(block)?.[1]),
  }));

afterEach(() => vi.restoreAllMocks());

describe('rate limiting', () => {
  it('wrangler.toml declares, for production, the binding every group needs', () => {
    for (const group of groups)
      expect(declared.find((d) => d.name === bindingName(group))).toMatchObject({
        limit: LIMITS[group],
        period: 60,
      });
    expect(new Set(declared.map((d) => d.namespace)).size).toBe(declared.length);
  });

  it('in production every group counts through its binding, keyed by group and address', async () => {
    for (const group of groups) {
      const { keys, binding } = fake(false);
      const env = { ENV: 'production', [bindingName(group)]: binding } as unknown as Env;
      expect(await limiterFor(env, group).hit('1.2.3.4')).toEqual({ ok: false, retryAfter: 60 });
      expect(keys).toEqual([`${group}:1.2.3.4`]);
    }
  });

  it('in production a missing binding is an error, never the in-memory limiter', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(limiterFor({ ENV: 'production' } as Env, 'booking').hit('x')).rejects.toMatchObject({
      status: 500,
      code: 'COMMON_MISCONFIGURED',
    });
  });

  it('local development counts in memory and ignores any binding', async () => {
    const { keys, binding } = fake(false);
    const env = { ENV: 'development', LIMIT_3: binding } as unknown as Env;
    const limiter = limiterFor(env, 'enquiry');
    for (let i = 0; i < 3; i++) expect((await limiter.hit('mem')).ok).toBe(true);
    expect((await limiter.hit('mem')).ok).toBe(false);
    expect(keys).toEqual([]);
  });
});
