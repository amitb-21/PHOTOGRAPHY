# DESIGN — "Cinematic editorial"

The single design record. Merged on 2026-12-08 from the owner's brief `DESIGN_V2.md` (kept alongside, not updated further) and the performance, accessibility and timing rules that carry over. It replaces Palette D's type scale, the Cormorant Garamond / Manrope / Caveat fonts and the old motion map.

**Chosen look:** direction A ("The Album": magazine layouts), plus a contact sheet on the story page and gallery-labelled prints hung from a champagne line.

**When:** the effects move earlier than their original phases and are built now for the pages that exist. Packages, estimator, booking, payment, receipt and booking-status designs (§6a, and E13 on confirmation) apply when those pages are built in Phases 2–5.

Scope: this is a photography studio's website only — portfolio, stories, films, packages, booking, payments, receipts, cancellations, and the owner's admin. Nothing from the reference sites' own content (snacks, agency services) carries over.

Sources: smartthings.de (type-led layout, line-draw list, hero shrink, zoom-through-text ending) and jaxsnacks.com (focus fly-in, video card growth, tilted sections, marquee, colour journey, arch masks, word highlight, physics). We copy **techniques**, not their loudness: timing is slower and softer, like film.

## 1. Principles

1. **Type is the main graphic.** Huge display type, tiny precise labels. Scale contrast does the work, not decoration.
2. **Photos dominate.** 60–70% of the viewport; full-bleed or deliberately off-centre. Never small card grids on public pages.
3. **One idea per screen.** Each section has one headline, one picture or one interaction.
4. **Camera language.** Focus, exposure, shutter, prints, contact sheets, film date-stamps. Every effect should feel like photography.
5. **Calm, cinematic motion.** Slow eases, scroll-tied where possible; nothing bounces or jiggles except physics petals at celebration moments.
6. **Restraint in colour.** Cream and navy carry the page; champagne marks details; marigold appears only at celebration moments.
7. **No template tells.** No centred-everything, no rounded card grids, no drop-shadow boxes, no stock icons in circles, no gradient buttons.

## 2. Typography

| Role | Font | Weights | Use |
|---|---|---|---|
| Display | **Bodoni Moda** (variable, OFL) | 400–900 + italic | Hero, section titles, giant statement words, zoom-through letter. High-contrast fashion serif: hairlines + heavy stems |
| Text / UI | **Schibsted Grotesk** (OFL) | 400, 500, 700 | Body, navigation, buttons, forms, admin |
| Labels | **IBM Plex Mono** (OFL) | 400, 500 | Camera readouts (f/1.8 · 1/250), numbered labels ("01 — Weddings"), dates, prices in tables, film date-stamps on prints |

Why: Bodoni reads luxury/editorial (wedding magazines) and its heavy stems make the zoom-through-text effect work. Schibsted is a characterful grotesk, far less generic than Inter/Manrope. The mono ties everything to camera metadata.

Rules:
- Self-hosted WOFF2 (Latin subset + ₹ U+20B9). Verify ₹ in each file; if a font lacks it, render currency with IBM Plex Sans as fallback.
- Display letter-spacing −0.02em to −0.04em at large sizes; line-height 0.92–1.0.
- Italic Bodoni for one emotional word per headline ("Stories you can *feel* again").
- Labels: uppercase only in mono, tracked +0.08em, 11–13 px. Never uppercase serif or body text.
- Numerals in prices: tabular (mono or `font-variant-numeric: tabular-nums`).

### Type scale (fluid)

| Token | Size | Font |
|---|---|---|
| `--t-giant` | `clamp(4.5rem, 14vw, 13rem)` | Bodoni 800–900 (statement words, zoom text, "Plan. Shoot. Relive.") |
| `--t-hero` | `clamp(3.25rem, 9vw, 9rem)` | Bodoni 700 |
| `--t-h1` | `clamp(2.5rem, 6vw, 5.5rem)` | Bodoni 600 |
| `--t-h2` | `clamp(2rem, 4vw, 3.5rem)` | Bodoni 500 |
| `--t-h3` | `clamp(1.25rem, 2vw, 1.75rem)` | Schibsted 700 |
| `--t-lead` | `clamp(1.125rem, 1.6vw, 1.5rem)` | Schibsted 400 (italic Bodoni allowed for pull quotes) |
| `--t-body` | `1.0625rem` (17 px), line-height 1.6 | Schibsted 400 |
| `--t-small` | `0.875rem` | Schibsted 500 |
| `--t-label` | `0.75rem`, +0.08em, uppercase | Plex Mono 500 |

## 3. Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `--cream` | `#F5F3EE` | — | Main light background |
| `--paper` | `#FBFAF6` | — | Print borders, admin panels |
| `--navy` | `#1F2D4D` | — | Bands, buttons, text accent |
| `--midnight` | `#0B1020` | `#0B1020` | Dark background, cinematic sections |
| `--ink` | `#141B2D` | `#ECE7DD` | Text |
| `--muted` | `#5F6573` | `#9097A8` | Secondary text |
| `--champagne` | `#C2A878` | `#D4BC8A` | Hairlines, numbers, focus brackets, dark-mode buttons (decoration only on cream) |
| `--marigold` | `#E8A33D` | `#E8A33D` | Celebration only: petals, film date-stamp, booking confirmed |
| `--lightbox` | `#0A0A0B` | `#0A0A0B` | Photo viewer |

- **Scroll colour journey (home):** cream → golden (`#EEE2C8`) → navy → midnight, like daylight to evening at a wedding. Each section names its hour; the page fades to it (0.9 s) when the section reaches mid-screen, and from dusk on the text turns light. Not scrubbed, so text never sits on a half-way grey.
- Bands are full-bleed solid colour (navy or midnight), never boxed.
- Dark mode: midnight base, cream text, champagne accents; the colour journey becomes midnight → navy → midnight.

## 4. Layout and components

- **Grid:** 12 columns, max content 1240 px, gutters `clamp(16px, 2vw, 32px)`; bands and photos break out full-bleed.
- **Spacing:** 8-pt scale; section padding `clamp(80px, 12vw, 200px)` vertical. Generous empty space is part of the look.
- **Composition:** off-centre; headlines overlap photos; numbered sections ("01 —", "02 —") in mono at the top-left of each section.
- **Hairlines:** 1 px champagne (on navy) or ink at 15% (on cream); they draw in on scroll.
- **Photos:** square corners (prints). Exceptions: the highlight-film card (radius 20 px while small, 0 at full screen) and circular marquee thumbnails.
- **Buttons:** pill shape, Schibsted 700 uppercase 14 px +0.04em; primary = navy on cream / champagne on midnight; secondary = 1 px outline. Hover: fill slides in from left. Press: scale 0.97.
- **Links:** underline draws from left on hover.
- **Cursor (desktop):** viewfinder brackets; label "View", "Drag", "Play".
- **Arch mask:** mandap/temple arch (semicircle top, straight sides) for ritual photos (haldi, mehendi, pheras).
- **Film date-stamp:** prints carry a marigold mono stamp in the corner ("14 02 '27") like a film camera.

## 5. Motion system

Libraries: GSAP (ScrollTrigger, Flip, SplitText, Draggable, Inertia), Lenis; Matter.js only for petals (lazy-loaded); Three.js only for desktop Exhibit view (lazy-loaded).

- Eases: `power3.out` for entrances, `expo.out` for reveals, `none` for scrubbed scroll. Entrances 0.8–1.2 s; micro-interactions 0.15–0.25 s; keyboard ≤ 0.25 s.
- Scroll-scrubbed effects use `scrub: 0.6–1` (slight smoothing, film feel).
- Reduced motion: everything static, final state shown, no intro, no physics, no Lenis.
- Phones: same ideas, shorter scroll distances, fewer particles, no Three.js.

### Effect library

| Code | Effect | Source | Technique |
|---|---|---|---|
| E1 | Shutter intro | demo | Focal-plane slats + single ≤30% flash, once per session |
| E2 | Hero shrink | smartthings | Giant Bodoni headline scales down (scrub). Wide screens: the opening holds (pin, 80% of a screen) while the headline shrinks to 0.42 and the photo pushes in; phones: it shrinks as it scrolls away |
| E3 | Focus fly-in | jax | Photo enters huge + blurred in foreground → shrinks, rotates ±4°, sharpens over headline |
| E4 | Event marquee | jax | Infinite sideways "Weddings · Haldi · Mehendi · Sangeet · Reception" with circular photos; follows the scroll direction; pause on hover; stands still and wrapped without motion |
| E5 | Tilted section entry | jax | Section enters rotated 2–3°, straightens as it covers the previous one |
| E6 | Arc carousel | Adolfsson | CSS 3D looping arc; swipe row on phones |
| E7 | Highlight film | jax | Rounded video card grows to full screen (scrub); wide screens hold it there a moment with a "Keep scrolling" hint |
| E8 | Line-draw list | smartthings | Numbered rows; hairline scaleX 0→1, details fade up |
| E9 | Arch reveal | jax | Arch-masked photo; mask opens upward on scroll |
| E10 | Prints table | Meech213 | Draggable prints with date-stamps, inertia throw; tap-spread on phones |
| E11 | Darkroom develop | demo | Overexposed/soft → sharp on enter |
| E12 | Word highlight | jax | "Plan. Shoot. Relive." words light up champagne one by one (scrub) |
| E13 | Physics petals | jax | Matter.js marigold petals tumble and pile around the CTA |
| E14 | Zoom-through-text | smartthings | Pinned; text scales into a Bodoni stem until navy fills screen → final CTA |
| E15 | Colour journey | jax | Background interpolates cream → navy → midnight with scroll |
| E16 | Exhibit view | Hearst | Optional desktop 3D walk-through on story pages (Three.js) |
| E17 | Iris theme toggle | demo | Circular reveal from toggle |

## 6. Page compositions

**Home** (E15 colour journey runs across the whole page)
1. E1 shutter intro → hero: E2 giant "Stories you can *feel* again" shrinking + E3 photo focusing in. On wide screens the photo fills the first screen and the words sit on it over a midnight fade (owner's pick, 2026-12-08); on phones the words come first, then the photo.
2. E4 event marquee.
3. "01 — Featured weddings": E5 tilted entry + E6 arc carousel.
4. E7 highlight film.
5. "02 — What we do": navy band with E8 line-draw services list.
6. "03 — Every ritual": E9 arch photos (haldi, mehendi, pheras).
7. "04 — Moments": E10 prints table.
8. Testimonials: large italic Bodoni quotes, one at a time.
9. E12 "Plan. Shoot. Relive." → "Book your date" CTA with E13 petals.
10. E14 zoom-through-text ending ("Your story begins here" → navy CTA) → footer.

**Portfolio / category:** opens on a leaning wall of the studio's photos under the title; its columns settle on load and slide with the scroll. Below, a gallery wall: framed covers with centred labels on the tinted ground; E11 develop; cover click = Flip transition into the story.
**Story:** E3 focus fly-in for the cover; photos in asymmetric full-bleed layout with E11; chapter titles in Bodoni italic; "Exhibit view" button (E16, desktop). Between the cover and the first chapter, all the story's photos pour in from above, circle together and sweep away to the left (scroll-tied and reversible; held on screen on wide screens, passing through on phones; hidden without JavaScript or with reduced motion, as every photo appears again below). After the Mehendi chapter, one pinned stage shows the phases of the wedding, each filling the whole screen like a page of its own (wide photos on wide screens, tall on phones, cropped by focal point), each arriving from a different side (shuffled per visit), zooming in a little, then leaving to the left (the page's only pin; a plain list without JavaScript or with reduced motion). The mouse wheel is 5% heavier on that stage and on night chapters; touch scrolling is never altered.
**Films:** dark in both themes, like a screening room. Opens with two crossing strips of film under a projector beam, running in opposite directions with the scroll. Then E7 card growth per film; a poster from the studio's own photos; click-to-load video; optional subtle sound bars.
**Packages:** E8 line-draw list per package; prices in mono; estimator with counting price; booking confirmation with E13 petals.
**About:** a lens opens from a small circle until the studio photo fills the screen (one pin), then the text reads as a signed letter with a drop capital.
**Contact:** an envelope opens and the details rise out of it as an invitation card with a mandap-arch top, with falling petals (E13); then the E14 ending.
These four pages leave out the footer's large invitation, so each ends in its own way. Without JavaScript or with reduced motion each opening shows its finished state.

## 6a. Studio feature pages (booking, payments, customer)

These pages serve the studio's actual features (SPEC.md). Clarity beats effects here: motion is micro-feedback only, except the booking-confirmed moment.

- **Packages + estimator (`/packages`, `/book`):** step header in mono ("STEP 2 OF 5 · DATES"); package cards as large type rows (E8 style), not boxes; add-ons as toggle rows with prices in mono; the live total in Bodoni 700 at `--t-h1`, counting smoothly on change; sticky total bar on phones.
- **Availability calendar:** month grid in Schibsted; free dates plain, booked dates struck through in muted ink, selected dates filled navy with cream numerals, held-by-you dates outlined champagne; legend in mono.
- **Multi-day selection:** each chosen day becomes a row (date in mono, event label editable: Haldi / Wedding / Reception…, hours).
- **Payment instructions:** UPI as a large QR on a paper print card with a marigold date-stamp; "Pay with UPI app" pill button on phones; bank details as copy-able mono rows; UTR form in one calm column.
- **Booking confirmed:** E13 petals + the card flips to confirmation; booking code shown large in mono.
- **Booking status page (`/booking/?c=`):** timeline of states (Requested → Payment submitted → Confirmed) drawn as a hairline with champagne dots; payments and receipts as rows; actions as pill buttons (Pay balance, Request new dates, Request cancellation).
- **Receipts / refund notes (PDF):** paper-white, studio wordmark in Bodoni, all figures in mono, thin champagne rules; same layout in receipt and tax-invoice mode.
- **Price changed (409):** calm inline notice — "Price updated from ₹X to ₹Y" in Bodoni italic with Confirm / Back pills.
- **Errors and empty states:** one Bodoni italic line + one action; never raw errors.

## 7. Admin and login

Admin must feel like the same brand, but calm and fast (no scroll effects).

- **Login:** split screen. Left (desktop) or top (phone): full-bleed studio photo with slow E11 develop on load and champagne focus brackets. Right: cream panel, studio wordmark in Bodoni, "Welcome back" in Bodoni italic, fields with mono labels, navy pill button. On success: E17-style iris transition into the dashboard.
- **Shell:** midnight sidebar (desktop) / bottom tab bar (phone) with Schibsted labels and champagne active marker; cream workspace.
- **Page titles:** Bodoni 600, `--t-h2`; section labels in mono ("STORIES · 12").
- **Stats cards (later dashboard):** big Bodoni numbers, mono labels, hairline dividers — no boxes with shadows.
- **Stories:** photo-first grid (cover image large, title in Bodoni below), status as mono pill (DRAFT / LIVE).
- **Uploads:** each thumbnail "develops" from overexposed to sharp as its upload completes; overall progress as a champagne hairline across the top.
- **Bookings and payments (Phases 3–4):** calendar with team-coloured chips (champagne / navy per tier); bookings table with mono status pills (PENDING · SUBMITTED · CONFIRMED · CANCELLED); verification queue as large cards (amount in Bodoni, UTR in mono, screenshot thumbnail, Verify / Reject pills); payments ledger with tabular mono figures; cancellations and refunds queues in the same pattern.
- **Packages, teams, settings:** form sections with mono labels, hairline dividers, live preview of the price card as the owner edits.
- **Empty states:** a single elegant line in Bodoni italic + one pill button ("Add your first story"), no clip-art.
- **Toasts:** midnight pill, cream text, mono timestamp.
- Mobile-first rules from DECISIONS.md still apply (390 px, 44 px targets).

## 8. Performance budget

- LCP ≤ 2.5 s mobile; CLS ≤ 0.1.
- Motion JS on initial load ≤ 100 KB gzipped; Matter.js, Three.js, SplitText and video loaded only when their section nears the viewport.
- Fonts: preload Bodoni (display weight used above the fold) and Schibsted 400; others swap.
- Max one pinned section on screen at a time; never pin on phones for more than ~1.5 viewport heights.

## 9. Photos of any shape

- **Shown in full, never cropped:** story page spreads (a landscape takes the full width; two portraits or squares sit side by side, stacked and offset on phones; a lone one shares its spread with words, alternating sides), the portfolio page's masonry of story covers, the contact sheet (swipeable strip on phones, justified rows on desktop), the lightbox (`object-fit: contain`) and prints (the frame follows the photo).
- **Fixed-shape slots** (hero, arc cards, arches, marquee circles, covers elsewhere) use `object-fit: cover` with the photo's focal point as `object-position`. Default focal point: x 0.5, y 0.35. The owner sets it in the admin (a photo's ⋯ menu: tap the spot, or use the two sliders) with previews of each slot. The same menu marks the photo's ceremony, for one photo or for it and every photo after it.
- **Hero:** a landscape photo on desktop and a portrait on phones (owner's choice, otherwise the first portrait of the same story). Arch slots prefer portraits.
- Every image has `width` and `height`, so nothing shifts as it loads.
- The spread picker (`apps/web/src/lib/spreads.ts`) and `object-position` (`apps/web/src/lib/focal.ts`) are pure, tested functions.

## 10. Fonts and themes in code

- Self-hosted from `@fontsource` (`apps/web/src/styles/fonts-v2.css`): Bodoni Moda variable (weight + optical size, roman and italic), Schibsted Grotesk 400/500/700, IBM Plex Mono 400/500. `font-display: swap`; no font service.
- **₹ (U+20B9):** present in the extended files of Schibsted Grotesk and IBM Plex Mono, absent from Bodoni Moda. IBM Plex Sans supplies it in display text. Each ₹ face has its own `unicode-range`, so it downloads only where a price appears.
- Themes use CSS `light-dark()` with `color-scheme`; the toggle sets `data-theme` on `<html>`; the default follows the system.
- Champagne on cream fails text contrast, so there it is decoration only. The lightbox stays neutral near-black.

## 11. Motion rules that carry over

Lenis + ScrollTrigger sync:
```js
const lenis = new Lenis({ lerp: 0.09 });
lenis.on('scroll', ScrollTrigger.update);
gsap.ticker.add((t) => lenis.raf(t * 1000));
gsap.ticker.lagSmoothing(0);
```

### Motion timing rules (owner-approved, see DECISIONS.md → Motion decisions)

- Key-triggered transitions (arrow keys, Esc in carousel and lightbox) take about 0.25 s at most. Pointer, button and drag timing is unchanged (carousel settle 0.6 s, lightbox open 0.55 s).
- Signature moments may exceed 300 ms (marketing exception). The intro runs once per session and is always skippable.
- **Intro flash:** one single flash, at most 30% white opacity; the flash layer is never created under `prefers-reduced-motion`. Tested in Playwright.
- Card hinge (booking flip) keeps ease-in on its first half; `--line` borders stay; the global reduced-motion CSS keeps `!important` as a safety net.

## 12. Performance and accessibility rules

- Animate only `transform`, `opacity`, `clip-path`, `filter` (filter only on a few elements at once).
- Three.js/WebGL: desktop only, loaded only on pages that use it, paused off-screen.
- `prefers-reduced-motion: reduce` → no intro, no Lenis, no reveals, no petals; content shown immediately.
- Public pages fully readable with JS off; never set hidden initial states in CSS — set them in JS.
- Images: WebP, `srcset` (640/960/1280/2048), `loading="lazy"` except hero; explicit width/height to avoid layout shift.
- Targets (check with Lighthouse on mobile): LCP ≤ 2.5 s, CLS ≤ 0.1, JS for motion ≤ ~100 KB gzipped on public pages (excluding optional Three.js).
- Touch targets ≥ 44 px; visible focus; keyboard access for carousel, lightbox, prints (shuffle button as alternative to drag).

### Inspiration (researched)

- Meech213 (Awwwards SOTD Jun 2026): portraits scattered like prints on a table.
- Hearst Exhibit 2026 (SOTD Aug 2026): moving between photos like walking room to room.
- Mark Clennon (SOTD Mar 2025): calm grey/black palette, smooth gallery transitions.
- Gavin Schneider Productions (SOTD Mar 2026): motion and stills split; fast route to the stills grid.
- Mathias Adolfsson portfolio (Codrops, Nov 2026): projects on a curved arc opening into barrel galleries (Three.js + GSAP).
- Untraditional Weddingfilms (Awwwards HM): custom audio visualiser on films.
- OBSESD (Awwwards HM May 2025, now archived): two colours only, #1C1B1A / #FAF8F1.
- Codrops tutorials: Astro + GSAP minimal portfolio (Feb 2026); scroll-revealed WebGL gallery with GSAP, Three.js, Astro, Barba (Feb 2026).
