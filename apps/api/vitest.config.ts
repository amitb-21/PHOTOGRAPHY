import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, 'migrations'));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.toml' },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            REBUILD_HOOK_URL: 'http://127.0.0.1:8788/rebuild',
            TURNSTILE_STUB: '1',
            IP_HASH_SECRET: 'test-only-secret-for-vitest-0123456789',
            GALLERY_SECRET: 'test-only-gallery-secret-0123456789',
          },
        },
      }),
    ],
    test: { setupFiles: ['./test/setup.ts'] },
  };
});
