import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const smoke = /smoke\.spec\.ts/;

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results/artifacts', // screenshots go to ./test-results/screenshots (not wiped between runs)
  timeout: 60_000,
  expect: { timeout: 8_000 },
  fullyParallel: true,
  retries: 1, // one retry; a test that needs it is reported as flaky, not silently green
  workers: process.env.CI ? 2 : 3, // heavy animation: more workers starve the page and cause false timeouts
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'test-results/report' }]],
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: {
    // `pnpm test:e2e` builds first; this serves the production build.
    command: `pnpm exec astro preview --host 127.0.0.1 --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    { name: 'desktop-chrome', use: { ...devices['Desktop Chrome'] }, testMatch: smoke },
    { name: 'desktop-firefox', use: { ...devices['Desktop Firefox'] }, testMatch: smoke },
    { name: 'desktop-webkit', use: { ...devices['Desktop Safari'] }, testMatch: smoke },
    { name: 'pixel-7', use: { ...devices['Pixel 7'] }, testMatch: smoke },
    { name: 'iphone-14', use: { ...devices['iPhone 14'] }, testMatch: smoke },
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
