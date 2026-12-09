# @studio/motion (browser package)

Scroll and page effects, each one a small module, started from markup. A page names an effect with `data-effect="name"` (several names separated by spaces); one registry starts it, applies `prefers-reduced-motion` in one place, and can undo it. Depends only on GSAP (+ ScrollTrigger, SplitText) and Lenis.

## Public API (`src/index.ts`)

| Export | What it is |
| --- | --- |
| `createBrowserMotion(effects)` | The registry wired to the browser. Returns `{ bind, destroy }`. Add your own effects beside `standardEffects` |
| `bind({ root?, only?, ready? })` | Starts every `data-effect` under `root`. Skipped under reduced motion unless the effect says `reducedMotion: 'run'`. Binding twice does nothing. Effects with a `play()` (fly-in, rise-lines) wait for `ready` (e.g. the intro) |
| `defineEffect({ name, order?, reducedMotion?, init(el, options, ctx) })` | Write an effect. `init` returns `{ play?, destroy? }` or nothing. `ctx.index` is the element's position among the same effect |
| `createMotion(effects, env)` | The registry without GSAP or `window`, for tests |
| Effects | `smooth-scroll` (on `<body>`), `theme-toggle`, `fly-in`, `rise-lines`, `hero-shrink`, `marquee`, `tilted`, `film-grow`, `grow-card`, `line-draw`, `arch-fill`, `slow-down`, `develop`, `colour-journey`, `wall`, `reels`, `lens` |
| `qs`, `qsa`, `reducedMotion`, `phoneMQ`, `finePointer`, `lockScroll`, `unlockScroll`, `scrollTop`, `setScrollWeight` | Small helpers and scroll control |

## Options

Per element, as JSON keyed by effect name: `data-effect-options='{"fly-in":{"tilt":-3},"rise-lines":{"delay":500}}'`. The options of each effect are in its file header.

## Order

Pinned sections must be created top to bottom, so `order` (lower first, default 100) then page order decides the start order. Unpinned effects are not affected by it; the layout is refreshed once after binding.

## Dependencies

`gsap`, `lenis`. Browser only (importing it needs `window`). No studio names, copy or colours: studio-specific effects (prints, zoom-through, swirl, phase stage, petals, envelope…) live in the app (`apps/web/src/motion/effects.ts`) and register in the same registry.

## Config

None. Markup contract: the parts an effect looks for inside its element are listed in its file header (for example `[data-film-screen]`).

## Copy it into another project

Copy `packages/motion`, call `createBrowserMotion(standardEffects)` once, add `data-effect` to your markup, call `motion.bind()` from the page script.
