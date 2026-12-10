/** Helpers for the public-page, admin and "done when" specs. */
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type TestInfo } from '@playwright/test';

/**
 * axe (WCAG 2.0–2.2 A/AA plus best practices) on what is on screen, in light and dark, on Chromium and WebKit.
 * Motion is switched off
 * first so that nothing is measured half way through a fade.
 */
export async function scan(page: Page, label: string) {
  // Chromium and WebKit only (DECISIONS #33): axe crashes the Firefox test browser. The rest of each test runs there.
  if (page.context().browser()?.browserType().name() === 'firefox') return;
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    // WebKit repaints a moment after the switch; scanning at once would mix the two themes.
    await expect(page.locator('body')).toHaveCSS(
      'background-color',
      colorScheme === 'dark' ? 'rgb(11, 16, 32)' : 'rgb(245, 243, 238)',
    );
    // Retried until the repaint has settled everywhere; a real violation is still there on every attempt.
    await expect(async () => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze();
      const summary = violations.map(
        (v) =>
          `${v.id} (${v.impact}): ${v.nodes
            .slice(0, 4)
            .map((n) => n.target.join(' '))
            .join(' | ')}`,
      );
      expect(summary, `axe on ${label}, ${colorScheme}`).toEqual([]);
    }).toPass({ timeout: 15_000, intervals: [250, 500, 1000, 2000] });
  }
  await page.emulateMedia({ colorScheme: null, reducedMotion: null });
}

/** Phones: no sideways scrolling, and every control at least 44 px both ways. */
export async function phoneLayout(page: Page, isMobile: boolean, label: string) {
  if (!isMobile) return;
  const found = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    small: [
      ...document.querySelectorAll<HTMLElement>(
        'a, button, select, textarea, input:not([type=file], [type=checkbox], [type=hidden]), label.a-check, label.a-file',
      ),
    ]
      // a radio inside a label is tapped by the whole row: measure that
      .map((e) => (e.matches('input[type=radio]') ? (e.closest('label') ?? e) : e))
      .filter((e) => !e.classList.contains('skip') && !e.classList.contains('sr-only'))
      .map((e) => ({ e, r: e.getBoundingClientRect(), cs: getComputedStyle(e) }))
      .filter(({ r, cs }) => r.width > 0 && r.height > 0 && cs.visibility !== 'hidden')
      .filter(({ r }) => r.width < 43.5 || r.height < 43.5)
      .map(
        ({ e, r }) =>
          `${e.tagName} "${(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40)}" ${Math.round(r.width)}x${Math.round(r.height)}`,
      ),
  }));
  expect(found, `phone layout on ${label}`).toEqual({ overflow: 0, small: [] });
}

/** Bring every picture into view (also sideways, in swipe rows) so lazy ones load; none may be broken. Failures name the pictures. */
export async function imagesLoad(page: Page) {
  await page.evaluate(async () => {
    for (const img of document.images) {
      if (img.offsetParent === null) continue;
      img.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    window.scrollTo(0, 0);
    // Pictures in a moving strip (the films page marquee) can sit far outside the screen at this moment, where the
    // browser would not load them yet. Whether they are broken is what is checked here, so load them now.
    for (const img of document.images) if (img.loading === 'lazy' && !img.complete) img.loading = 'eager';
  });
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          [...document.images]
            .filter(
              (i) => i.getAttribute('src') && i.offsetParent !== null && !(i.complete && i.naturalWidth > 0),
            )
            .map((i) => {
              const r = i.getBoundingClientRect();
              return `${i.currentSrc || i.src} (complete: ${i.complete}, ${i.loading}, at ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}, viewport ${innerWidth}x${innerHeight}, in <${i.parentElement?.className}> of <${i.closest('[data-effect]')?.getAttribute('data-effect')}>)`;
            }),
        ),
      { timeout: 15_000 },
    )
    .toEqual([]);
}

/** Each test signs in from its own address, so the 5-per-minute login limit is not shared between tests. */
export const uniqueIp = () =>
  `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

export const credentials = () => {
  const email = process.env.SEED_ADMIN_EMAIL;
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password) throw new Error('No seeded admin: run through `pnpm --filter web test:e2e`');
  return { email, password };
};

/** Sign in without the form (the form has its own test). The cookie is shared with the page. */
export async function signIn(page: Page, baseURL: string) {
  const res = await page.request.post('/api/admin/auth/login', {
    data: credentials(),
    headers: { Origin: baseURL, 'CF-Connecting-IP': uniqueIp() },
  });
  expect(res.status(), await res.text()).toBe(200);
}

/** A name no other test (or retry) will have used. */
export const unique = (info: TestInfo, what: string) =>
  `${what} ${info.project.name} ${Date.now().toString(36)}`;
