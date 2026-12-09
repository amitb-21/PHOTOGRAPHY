# @studio/ui (Astro + CSS package)

The visual base of the public site: design tokens, base styles and the shared components. It contains no studio name, colour, typeface or copy: the app supplies those.

## Public API

| Import | What it is |
| --- | --- |
| `@studio/ui/tokens.css` | Type scale (`--t-giant` … `--t-lead`), spacing (`--gutter`, `--pad`, `--section`), light/dark switching (`:root[data-theme]`) |
| `@studio/ui/base.css` | Reset, smooth-scroll helpers (Lenis classes), `.sr-only`, `.skip` link, focus ring, the `.pic` photo frame |
| `@studio/ui/Pic.astro` | A photo with srcset, fixed size (no layout shift), optional `cover` crop at the focal point |
| `@studio/ui/Icons.astro` | The WhatsApp and phone icons |
| `@studio/ui` (`src/index.ts`) | `picFrame`, `picImageStyle`, `picLoading`: the logic behind `Pic`, unit-tested |

## What the app must provide

Brand colours (`--bg`, `--tint`, `--ink`, `--muted`, `--accent`, `--on-accent`, `--rule`) and typefaces (`--font-display`, `--font-text`, `--font-label`). In this repo they live in `apps/web/src/styles/brand.css` and `fonts-v2.css`: change those two files to restyle the site.

## Dependencies

`@studio/shared` (the `PublicPhoto` type), `@studio/media` (focal point). No runtime JavaScript.

## Config

Import order in the app's stylesheet: `tokens.css`, the app's brand file, `base.css`, then app styles (see `apps/web/src/styles/site.css`).

## Copy it into another project

Copy `packages/ui`, add the dependency, write your own `brand.css` and font file, import the CSS in that order.
