import { test, expect, type Page } from '@playwright/test';
import { collectErrors, frame, freezeClock, ready, GOLD } from '../helpers';

const label = (page: Page) => page.locator('.card[aria-current]').getAttribute('aria-label');

test.describe('Phase 0 demo page', () => {
  test('no console errors across load, scroll and interaction', async ({ page }) => {
    const errors = collectErrors(page);
    await ready(page);
    for (const id of ['stories', 'portfolio', 'moments', 'booking']) {
      await page.locator(`#${id}`).scrollIntoViewIfNeeded();
      await frame(page);
    }
    expect(errors).toEqual([]);
  });

  test('shutter intro runs, then is skipped once per session', async ({ page, hasTouch }) => {
    await freezeClock(page); // the intro cannot end on its own, so what we see below is the skip working
    await page.goto('/demo');
    await expect(page.locator('.intro__slats i')).toHaveCount(7);
    await page.getByRole('button', { name: 'Skip intro' }).waitFor({ state: 'visible' });
    // Skip: Esc on desktop, tap on the Skip button on touch
    // force: with the clock frozen there are no frames for Playwright's "stable" wait
    if (hasTouch) await page.getByRole('button', { name: 'Skip intro' }).tap({ force: true });
    else await page.keyboard.press('Escape');
    await expect(page.locator('#intro-cover')).toHaveCount(0, { timeout: 2_000 });
    expect(await page.evaluate(() => sessionStorage.getItem('intro-seen'))).toBe('1');
    await expect(page.locator('html')).not.toHaveClass(/lenis-stopped/);
    // Once per session: a reload shows no intro
    await page.reload();
    await expect(page.locator('#intro-cover')).toHaveCount(0);
  });

  test('intro still ends if the browser stops delivering animation frames', async ({ page }) => {
    // Frames stop as soon as the intro builds itself, as on a starved or throttled device.
    await page.addInitScript(() => {
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => (document.querySelector('.intro__slats') ? 0 : raf(cb));
    });
    await page.goto('/demo', { waitUntil: 'commit' });
    await page.locator('#intro-cover').waitFor({ state: 'attached' });
    await expect(page.locator('#intro-cover')).toHaveCount(0, { timeout: 6_000 });
    await expect(page.locator('html')).not.toHaveClass(/lenis-stopped/);
  });

  test('intro plays through on its own and "Replay intro" runs it again', async ({ page }) => {
    await page.goto('/demo', { waitUntil: 'commit' });
    await page.locator('#intro-cover').waitFor({ state: 'attached' });
    await expect(page.locator('#intro-cover')).toHaveCount(0, { timeout: 8_000 });
    const replay = page.getByRole('button', { name: 'Replay intro' });
    await replay.scrollIntoViewIfNeeded();
    await replay.click();
    await page.locator('#intro-cover').waitFor({ state: 'attached' });
    await expect(page.locator('#intro-cover')).toHaveCount(0, { timeout: 8_000 });
  });

  test('intro flash is a single flash, at most 30% white', async ({ page }) => {
    // Record every opacity value written to the flash layer (a MutationObserver sees each GSAP tick).
    // The clock is stepped by hand, so every frame of the intro is rendered however busy the machine is.
    await freezeClock(page);
    await page.addInitScript(() => {
      const w = window as unknown as { __flash: { max: number; peaks: number } };
      w.__flash = { max: 0, peaks: 0 };
      let low = true;
      const read = (el: Element) => {
        const o = Number(getComputedStyle(el).opacity);
        w.__flash.max = Math.max(w.__flash.max, o);
        if (low && o > 0.05) {
          w.__flash.peaks++;
          low = false;
        }
        if (o < 0.02) low = true;
      };
      new MutationObserver((records) => {
        for (const r of records) {
          const t = r.target as Element;
          if (t.classList?.contains('intro__flash')) read(t);
        }
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ['style'] });
    });
    await page.goto('/demo');
    await expect(page.locator('.intro__slats i')).toHaveCount(7);
    for (let ms = 0; ms < 2000; ms += 20) await page.clock.runFor(20);
    await expect(page.locator('#intro-cover')).toHaveCount(0);
    const f = await page.evaluate(
      () => (window as unknown as { __flash: { max: number; peaks: number } }).__flash,
    );
    expect(f.max).toBeGreaterThan(0.2); // it did flash
    expect(f.max).toBeLessThanOrEqual(0.3 + 0.005); // never brighter than 30% white
    expect(f.peaks).toBeLessThanOrEqual(1); // never more than one flash
  });

  test('hero focus pull locks: brackets turn gold, readout says LOCK, headline visible', async ({ page }) => {
    await ready(page);
    await expect(page.locator('.hero .vf')).toHaveCSS('color', GOLD);
    await expect(page.locator('.hero__title')).toBeVisible();
    await expect(page.locator('.hero__img')).toHaveCSS('filter', 'none');
  });

  test('carousel: loops with buttons and keys (arc) / swipes (flat)', async ({
    page,
    viewport,
    browserName,
  }) => {
    await ready(page);
    await page.locator('#stories').scrollIntoViewIfNeeded();
    const isArc = (viewport?.width ?? 0) >= 768;
    if (isArc) {
      await expect(page.locator('.carousel')).toHaveClass(/is-arc/);
      const first = await label(page);
      const cards = await page.locator('.card').count();
      const next = page.getByRole('button', { name: 'Next wedding' });
      const prev = page.getByRole('button', { name: 'Previous wedding' });
      let seen = first;
      for (let i = 0; i < cards; i++) {
        await next.click();
        await expect.poll(() => label(page)).not.toBe(seen);
        seen = (await label(page))!;
      }
      expect(await label(page)).toBe(first); // full lap returns to the start
      await prev.click();
      await expect.poll(() => label(page)).toContain('Diya & Karan'); // wrapped backwards past the first
      await page.locator('.carousel__track').focus();
      await page.keyboard.press('ArrowRight');
      await expect.poll(() => label(page)).toBe(first);
      await page.keyboard.press('ArrowLeft');
      await expect.poll(() => label(page)).toContain('Diya & Karan');
      // Both sides of the arc are filled
      const visible = await page
        .locator('.card')
        .evaluateAll((els) => els.filter((e) => (e as HTMLElement).style.visibility !== 'hidden').length);
      expect(visible).toBeGreaterThanOrEqual(7);
    } else {
      await expect(page.locator('.carousel')).not.toHaveClass(/is-arc/);
      const track = page.locator('.carousel__track');
      const box = (await track.boundingBox())!;
      const before = await track.evaluate((t) => t.scrollLeft);
      const y = box.y + Math.min(box.height / 2, 200);
      if (browserName === 'chromium') {
        const cdp = await page.context().newCDPSession(page);
        const pt = (x: number) => [{ x, y, id: 1 }];
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(box.x + 330) });
        for (let i = 1; i <= 12; i++) {
          await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: pt(box.x + 330 - i * 22),
          });
          await page.waitForTimeout(16);
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        // WebKit has no touch-injection API in Playwright: drive the native scroller instead (documented limitation)
        await track.evaluate((t) => t.scrollBy({ left: 280, behavior: 'smooth' }));
      }
      await expect.poll(() => track.evaluate((t) => t.scrollLeft)).toBeGreaterThan(before + 100);
    }
  });

  test('darkroom: every photo ends up developed (no filter left)', async ({ page }) => {
    await ready(page);
    const items = page.locator('.grid__item');
    const n = await items.count();
    for (let i = 0; i < n; i++) {
      await items.nth(i).scrollIntoViewIfNeeded();
      await frame(page);
    }
    await expect
      .poll(
        () =>
          page
            .locator('.grid__item img')
            .evaluateAll((imgs) => imgs.filter((i) => getComputedStyle(i).filter !== 'none').length),
        { timeout: 15_000 },
      )
      .toBe(0);
  });

  test('lightbox opens and closes; focus returns to the photo', async ({ page }) => {
    await ready(page);
    const thumb = page.getByRole('link', { name: /^Open photo:/ }).nth(1);
    await thumb.scrollIntoViewIfNeeded();
    await thumb.click();
    const lb = page.locator('[data-lightbox]');
    await expect(lb).toBeVisible();
    const closeBtn = page.getByRole('button', { name: 'Close photo viewer' });
    await expect(closeBtn).toBeFocused();
    await expect(page.locator('.lb__cap')).toContainText('2 / 12');
    await page.getByRole('button', { name: 'Next photo' }).click(); // immediately: must not be swallowed by the opening animation
    await expect(page.locator('.lb__cap')).toContainText('3 / 12');
    await page.keyboard.press('Escape');
    await expect(lb).toBeHidden({ timeout: 5_000 });
    await expect(page.locator('.grid__item').nth(2)).toBeFocused(); // closes onto the photo we navigated to
    // and again with the close button
    await page.locator('.grid__item').nth(1).click();
    await expect(lb).toBeVisible();
    await closeBtn.click();
    await expect(lb).toBeHidden({ timeout: 5_000 });
    await expect(page.locator('.grid__item').nth(1)).toBeFocused();
  });

  test('prints: stepped mouse drag moves a print (desktop) / tap spreads and stacks (phone)', async ({
    page,
    isMobile,
  }) => {
    await ready(page);
    const table = page.locator('[data-prints]');
    await table.scrollIntoViewIfNeeded();
    const action = page.locator('[data-prints-action]');
    if (!isMobile) {
      await expect(table).toHaveClass(/is-table/);
      await expect(action).toHaveText('Shuffle prints');
      const b = (await page.locator('.print').first().boundingBox())!;
      const cx = b.x + b.width / 2,
        cy = b.y + b.height / 2;
      // whichever print is on top at that point is the one we grab
      const idx = await page.evaluate(
        ([x, y]) => {
          const hit = document.elementFromPoint(x, y)?.closest('.print');
          return hit ? Array.from(document.querySelectorAll('.print')).indexOf(hit) : -1;
        },
        [cx, cy],
      );
      expect(idx).toBeGreaterThanOrEqual(0);
      const print = page.locator('.print').nth(idx);
      const before = await print.evaluate((e) => (e as HTMLElement).style.transform);
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      for (let i = 1; i <= 20; i++) await page.mouse.move(cx + i * 6, cy - i * 3);
      await page.mouse.up();
      await expect.poll(() => print.evaluate((e) => (e as HTMLElement).style.transform)).not.toBe(before);
      // shuffle button (keyboard alternative)
      await action.click();
      // after the shuffle settles, every print (rotation included) sits inside the table
      await expect
        .poll(() =>
          page.evaluate(() => {
            const t = document.querySelector('[data-prints]')!.getBoundingClientRect();
            return Array.from(document.querySelectorAll('.print')).every((p) => {
              const r = p.getBoundingClientRect();
              return (
                r.left >= t.left - 1 &&
                r.right <= t.right + 1 &&
                r.top >= t.top - 1 &&
                r.bottom <= t.bottom + 1
              );
            });
          }),
        )
        .toBe(true);
    } else {
      await expect(table).toHaveClass(/is-pile/);
      await expect(action).toHaveText('Spread prints');
      const h0 = (await table.boundingBox())!.height;
      await action.tap();
      await expect(action).toHaveText('Stack prints');
      await expect.poll(async () => (await table.boundingBox())!.height).toBeGreaterThan(h0 + 200);
      await table.locator('.print').first().tap(); // tapping the table also toggles
      await expect(action).toHaveText('Spread prints');
      await expect.poll(async () => (await table.boundingBox())!.height).toBeLessThan(h0 + 20);
    }
  });

  test('booking card flips, petals fall and clear, Start over works', async ({ page }) => {
    await ready(page);
    await page.locator('#booking').scrollIntoViewIfNeeded();
    await expect(page.locator('[data-bk-total]')).toHaveText('₹1,85,000');
    await expect(page.locator('[data-bk-advance]')).toHaveText('₹46,250');
    await page.getByRole('button', { name: 'Request booking' }).click();
    await expect(page.locator('body > canvas')).toHaveCount(1);
    await expect(page.locator('.bk__back')).toBeVisible();
    await expect(page.locator('#bk-back-title')).toBeFocused();
    await expect(page.locator('.bk__front')).toBeHidden();
    await expect(page.locator('body > canvas')).toHaveCount(0, { timeout: 15_000 });
    await page.getByRole('button', { name: 'Start over' }).click();
    await expect(page.locator('.bk__front')).toBeVisible();
  });

  test('theme toggle switches and persists', async ({ page }) => {
    await ready(page);
    const html = page.locator('html');
    const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const before = await bg();
    await page.getByRole('button', { name: 'Switch colour theme' }).click();
    await expect(html).toHaveAttribute('data-theme', /^(light|dark)$/);
    const chosen = await html.getAttribute('data-theme');
    await expect.poll(bg).not.toBe(before);
    await page.reload();
    await expect(html).toHaveAttribute('data-theme', chosen!);
  });

  test('no horizontal scroll', async ({ page }) => {
    await ready(page);
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(over).toBeLessThanOrEqual(0);
  });

  test('touch targets are at least 44 px (phones)', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone projects only');
    await ready(page);
    const small = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('a, button'))
        .filter((e) => !e.classList.contains('skip'))
        .map((e) => ({ e, r: e.getBoundingClientRect(), cs: getComputedStyle(e) }))
        .filter(
          ({ r, cs }) =>
            r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && (r.width < 43.5 || r.height < 43.5),
        )
        .map(
          ({ e, r }) =>
            `${e.className || e.tagName}:${e.textContent?.trim().slice(0, 20)} ${Math.round(r.width)}x${Math.round(r.height)}`,
        ),
    );
    expect(small).toEqual([]);
  });

  test('screenshots', async ({ page }, info) => {
    await ready(page);
    const dir = `${process.env.E2E_RUN_DIR}/screenshots`;
    await expect(page.locator('.hero__cta')).toHaveCSS('opacity', '1', { timeout: 20_000 });
    await frame(page);
    await page.screenshot({ path: `${dir}/${info.project.name}-1-hero.png` });
    await page.locator('#stories').scrollIntoViewIfNeeded();
    await expect(page.locator('.card[aria-current], .card').first()).toBeVisible();
    await frame(page);
    await page.screenshot({ path: `${dir}/${info.project.name}-2-carousel.png` });
  });
});
