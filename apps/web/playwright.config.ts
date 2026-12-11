import { defineConfig, devices } from '@playwright/test';

/**
 * Run with `pnpm --filter web test:e2e` (scripts/e2e-run.mjs): it provides the local Worker that serves both
 * the built site and the API, and runs the three suites one after another:
 *   site       public pages and the demo, in parallel
 *   admin      the dashboard, one test at a time (one shared database)
 *   done-when  publish a story, rebuild, see it on the site
 *   load       300 camera-size photos uploaded, time and memory measured (only when asked: `test:e2e load`)
 *
 * Accessibility (axe) scans run on Chromium and WebKit only (e2e/app.ts → scan); every functional check also runs
 * on Firefox.
 */
const suite = process.env.E2E_SUITE ?? 'site';
// One folder per run, so a rerun never overwrites the trace of an earlier failure. Workers inherit the variable.
process.env.E2E_RUN_DIR ??= `test-results/runs/${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}`;
const out = `${process.env.E2E_RUN_DIR}/${suite}`;

const special = /(reduced|nojs)\.spec\.ts/;
const device = (name: string, use: (typeof devices)[string]) => ({ name, use, testIgnore: special });

export default defineConfig({
  testDir: `./e2e/${suite}`,
  outputDir: `./${out}/artifacts`,
  timeout: suite === 'done-when' ? 180_000 : 60_000,
  expect: { timeout: 8_000 },
  fullyParallel: suite === 'site',
  retries: 1, // one retry; a test that needs it is reported as flaky, not silently green
  // heavy animation: more workers starve the page and cause false timeouts
  workers: suite === 'site' ? (process.env.CI ? 2 : 3) : 1,
  reporter: [['list'], ['html', { open: 'never', outputFolder: `${out}/report` }]],
  use: {
    baseURL: process.env.PUBLIC_API_URL ?? 'http://127.0.0.1:8787',
    // kept for every failed attempt, including one that passes on retry
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    device('desktop-chrome', devices['Desktop Chrome']),
    device('desktop-firefox', devices['Desktop Firefox']),
    device('desktop-webkit', devices['Desktop Safari']),
    device('pixel-7', devices['Pixel 7']),
    device('iphone-14', devices['iPhone 14']),
    {
      name: 'reduced-motion',
      use: { ...devices['Desktop Chrome'], reducedMotion: 'reduce' },
      testMatch: /reduced\.spec\.ts/,
    },
    {
      name: 'no-js',
      use: { ...devices['Desktop Chrome'], javaScriptEnabled: false },
      testMatch: /nojs\.spec\.ts/,
    },
  ],
});
