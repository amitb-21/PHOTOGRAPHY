# DESIGN — Palette D, type, motion

## Principles

- **Photos carry the colour.** UI stays two-tone (deep colour + cream), like award-winning wedding sites.
- **Motion is based on real photography and real objects** (shutter, focus, darkroom, prints, album), not generic fades.
- **3–4 big moments; everything else subtle.** Photos are never delayed by an effect.

## Palette D — Midnight and champagne

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#F5F3EE` | `#0B1020` | Page background |
| `--surface` | `#FFFFFF` | `#121933` | Cards, panels |
| `--ink` | `#141B2D` | `#ECE7DD` | Body text, headings |
| `--muted` | `#5F6573` | `#9097A8` | Secondary text |
| `--accent` | `#1F2D4D` | `#D4BC8A` | Buttons, links, active states |
| `--on-accent` | `#F5F3EE` | `#0B1020` | Text on accent |
| `--gold` | `#C2A878` | `#D4BC8A` | Decorative lines, dividers, small marks |
| `--line` | `rgba(20,27,45,.12)` | `rgba(236,231,221,.14)` | Borders |
| `--lightbox` | `#0A0A0B` | `#0A0A0B` | Full-screen photo view (neutral, both themes) |

Rules:
- Light-mode `--gold` (#C2A878) **fails text contrast on cream → decoration only.** Text/buttons use `--accent`.
- Lightbox is neutral near-black so photos aren't tinted navy.
- Implement with CSS `light-dark()` + `color-scheme`; toggle sets `data-theme` on `<html>`; default follows system.
- Admin uses the same tokens, calmer (no decorative gold).

## Typography

- **Headings:** Cormorant Garamond (500/600) — titles 32–52 px desktop, line-height 1.05, `text-wrap: balance`.
- **Body/UI:** Manrope (400/500) — 16–17 px, ≤ 70 characters per line.
- **Print captions (prints-table section only):** Caveat.
- Self-hosted from `@fontsource` (WOFF2, Latin subset only, `font-display: swap`); preload the heading font (Cormorant Garamond 500). No Google Fonts or any other font service. The Latin subset has no ₹ sign, which therefore comes from the system font.

## Motion system

Libraries: **GSAP** (core, ScrollTrigger, Flip, Draggable, SplitText — all free incl. commercial), **Lenis** (smooth scroll, synced to GSAP ticker), **Three.js** only if a desktop-only effect is approved (decision open; default is CSS 3D).

Lenis + ScrollTrigger sync:
```js
const lenis = new Lenis({ lerp: 0.09 });
lenis.on('scroll', ScrollTrigger.update);
gsap.ticker.add((t) => lenis.raf(t * 1000));
gsap.ticker.lagSmoothing(0);
```

### Signature moments

The Phase column is when the **production** version ships. Phase 0 builds demo versions of all of them.

| # | Where | Effect | Tech | Phone version | Phase |
|---|---|---|---|---|---|
| 1 | First visit | **Shutter intro:** viewfinder brackets + readouts (f/1.8 · 1/250 · ISO 200), focal-plane shutter slats open, one soft flash (≤ 30% white). ~1.2–1.6 s, skippable, once per session | GSAP + SVG/DOM | Same, shorter | 5 |
| 2 | Hero | **Focus pull:** autofocus "hunts" (blur 14→3→6→0 px) then locks; brackets turn gold; headline lines rise (SplitText); light film grain; parallax on scroll | GSAP + CSS filter | Same, no grain | 1 |
| 3 | Home: featured weddings | **Curved arc carousel** of ~10 stories; drag/swipe with inertia, snaps to card, arrow keys; slight scroll-linked drift | GSAP + CSS 3D (default) | Flat swipe carousel (native scroll-snap) | 2 |
| 4 | Portfolio grid | **Darkroom reveal:** each photo develops from overexposed/sepia/soft → sharp, staggered; inner parallax | ScrollTrigger.batch + CSS filter | Same, no parallax | 1 |
| 5 | Home: "Moments" | **Prints on a table:** draggable prints with handwritten captions, throw with friction; shuffle | GSAP Draggable (+ inertia) | Tap to spread/stack | 5 |
| 6 | Booking confirmed | **Petals:** marigold petals + champagne flecks fall; card flips to confirmation | Canvas particles | Fewer particles | 3 |

### Motion timing rules (owner-approved, see DECISIONS.md → Motion decisions)

- Key-triggered transitions (arrow keys, Esc in carousel and lightbox) take about 0.25 s at most. Pointer, button and drag timing is unchanged (carousel settle 0.6 s, lightbox open 0.55 s).
- Signature moments may exceed 300 ms (marketing exception). The intro runs once per session and is always skippable.
- **Intro flash:** one single flash, at most 30% white opacity; the flash layer is never created under `prefers-reduced-motion`. Tested in Playwright.
- Card hinge (booking flip) keeps ease-in on its first half; `--line` borders stay; the global reduced-motion CSS keeps `!important` as a safety net.

### Subtle, site-wide

- Lenis smooth scroll (off on reduced motion).
- **Iris theme toggle:** new theme opens in a circle from the toggle (View Transitions API + clip-path; instant fallback).
- **Viewfinder cursor** over photos on desktop (`pointer: fine` only), label "View"/"Drag".
- **Shutter-wipe page transition** (Astro View Transitions + GSAP) — Phase 5.
- **Thumbnail → full view** expands from the clicked photo (GSAP Flip); lightbox on `--lightbox`; swipe, arrow keys, Esc.
- Estimator: price counts up; package cards tilt toward cursor (desktop).

### Inspiration (researched)

- Meech213 (Awwwards SOTD Jun 2026): portraits scattered like prints on a table.
- Hearst Exhibit 2026 (SOTD Aug 2026): moving between photos like walking room to room.
- Mark Clennon (SOTD Mar 2025): calm grey/black palette, smooth gallery transitions.
- Gavin Schneider Productions (SOTD Mar 2026): motion and stills split; fast route to the stills grid.
- Mathias Adolfsson portfolio (Codrops, Nov 2026): projects on a curved arc opening into barrel galleries (Three.js + GSAP).
- Untraditional Weddingfilms (Awwwards HM): custom audio visualiser on films.
- OBSESD (Awwwards HM May 2025, now archived): two colours only, #1C1B1A / #FAF8F1.
- Codrops tutorials: Astro + GSAP minimal portfolio (Feb 2026); scroll-revealed WebGL gallery with GSAP, Three.js, Astro, Barba (Feb 2026).

## Performance and accessibility rules

- Animate only `transform`, `opacity`, `clip-path`, `filter` (filter only on a few elements at once).
- Three.js/WebGL: desktop only, loaded only on pages that use it, paused off-screen.
- `prefers-reduced-motion: reduce` → no intro, no Lenis, no reveals, no petals; content shown immediately.
- Public pages fully readable with JS off; never set hidden initial states in CSS — set them in JS.
- Images: WebP, `srcset` (640/1280/2048), `loading="lazy"` except hero; explicit width/height to avoid layout shift.
- Targets (check with Lighthouse on mobile): LCP ≤ 2.5 s, CLS ≤ 0.1, JS for motion ≤ ~100 KB gzipped on public pages (excluding optional Three.js).
- Touch targets ≥ 44 px; visible focus; keyboard access for carousel, lightbox, prints (shuffle button as alternative to drag).
