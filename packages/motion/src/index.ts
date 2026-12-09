// motion (browser package): effects bound to markup with data-effect, one registry, reduced motion handled in one place. See README.md.
export { createMotion, defineEffect, readOptions } from './registry';
export type { BindOptions, Effect, EffectContext, EffectInstance, Motion, MotionEnv } from './registry';
export { createBrowserMotion, refreshSoon } from './motion';
export { finePointer, phoneMQ, qs, qsa, reducedMotion } from './lib';
export { initScroll, lockScroll, scrollTop, setScrollWeight, unlockScroll } from './scroll';
export { initTheme } from './theme';
export { smoothScroll, themeToggle } from './effects/site';
export { flyIn } from './effects/fly-in';
export { riseLines } from './effects/rise-lines';
export { heroShrink } from './effects/hero-shrink';
export { marquee } from './effects/marquee';
export { tilted } from './effects/tilted';
export { filmGrow } from './effects/film-grow';
export { growCard } from './effects/grow-card';
export { lineDraw } from './effects/line-draw';
export { archFill } from './effects/arch-fill';
export { slowDown } from './effects/slow-down';
export { develop, developEffect, type DevelopOptions } from './effects/develop';
export { colourJourney } from './effects/colour-journey';
export { wall, reels, lens } from './effects/pages';

import type { Effect } from './registry';
import { archFill } from './effects/arch-fill';
import { colourJourney } from './effects/colour-journey';
import { developEffect } from './effects/develop';
import { filmGrow } from './effects/film-grow';
import { flyIn } from './effects/fly-in';
import { growCard } from './effects/grow-card';
import { heroShrink } from './effects/hero-shrink';
import { lineDraw } from './effects/line-draw';
import { marquee } from './effects/marquee';
import { reels, lens, wall } from './effects/pages';
import { riseLines } from './effects/rise-lines';
import { slowDown } from './effects/slow-down';
import { smoothScroll, themeToggle } from './effects/site';
import { tilted } from './effects/tilted';

/** Every effect in this package, ready to hand to `createBrowserMotion` (add your own beside them). */
export const standardEffects = [
  smoothScroll,
  themeToggle,
  flyIn,
  riseLines,
  heroShrink,
  colourJourney,
  marquee,
  tilted,
  filmGrow,
  growCard,
  lineDraw,
  archFill,
  slowDown,
  developEffect,
  wall,
  reels,
  lens,
] as unknown as Effect<never>[];
