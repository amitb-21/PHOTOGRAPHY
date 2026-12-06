import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:test';

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    DB: D1Database;
    BUCKET: R2Bucket;
    ENV: string;
    ALLOWED_ORIGINS: string;
    TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
  }
}

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
