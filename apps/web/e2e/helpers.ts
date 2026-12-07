import { expect, type Page, type ConsoleMessage } from '@playwright/test';

/** Load the page and wait until the intro (if any) is gone and the hero has locked focus. */
export async function ready(page: Page) {
  await page.goto('/demo');
  await expect(page.locator('#intro-cover')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator('[data-readout]')).toContainText('LOCK', { timeout: 10_000 });
}

/** Console errors/page errors, ignoring Google Fonts (blocked or slow networks must not fail the suite). */
export function collectErrors(page: Page) {
  const errors: string[] = [];
  const ignore = (url: string) => /fonts\.(googleapis|gstatic)\.com/.test(url);
  page.on('console', (m: ConsoleMessage) => {
    if (m.type() === 'error' && !ignore(m.location().url)) errors.push(`${m.text()} @ ${m.location().url}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

/** Resolve after the next painted frame (instead of arbitrary sleeps). */
export const frame = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );

export const GOLD = 'rgb(212, 188, 138)';

/** Freeze the page's clock (timers, animation frames, performance.now) so a 1.5 s animation cannot outrun the test. */
export async function freezeClock(page: Page) {
  await page.clock.install({ time: new Date('2027-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2027-01-01T00:00:01Z'));
}
