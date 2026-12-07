import { defineConfig } from 'vitest/config';

// Unit tests for build-time code only. Browser behaviour is covered by Playwright (e2e/).
export default defineConfig({ test: { include: ['src/**/*.test.ts'], environment: 'node' } });
