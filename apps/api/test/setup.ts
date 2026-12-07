import { applyD1Migrations, env } from 'cloudflare:test';
import type { Env as AppEnv } from '../src/env';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Cloudflare {
    interface Env extends AppEnv {
      TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
    }
  }
}

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

// The local rebuild hook URL must never hit the network in tests: record the call and answer 202.
declare global {
  var __hookCalls: string[];
}
globalThis.__hookCalls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.startsWith('http://127.0.0.1:8788/')) {
    globalThis.__hookCalls.push(url);
    return new Response(null, { status: 202 });
  }
  return realFetch(input, init);
}) as typeof fetch;
