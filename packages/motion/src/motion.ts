import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { createMotion, type BindOptions, type Effect } from './registry';

gsap.registerPlugin(ScrollTrigger);

/** Fonts and images change layout height; keep ScrollTrigger honest. */
export function refreshSoon() {
  const refresh = () => {
    ScrollTrigger.sort();
    ScrollTrigger.refresh();
  };
  window.addEventListener('load', refresh);
  setTimeout(refresh, 800);
}

/**
 * The registry wired to the browser: reduced-motion from the media query, one GSAP context per element
 * (so `destroy` undoes its tweens and scroll triggers), and a layout refresh after binding.
 */
export function createBrowserMotion(effects: Effect<never>[]) {
  const motion = createMotion(effects, {
    reducedMotion: () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    scope: (el) => {
      const ctx = gsap.context(() => {}, el);
      return { run: (fn) => ctx.add(fn) as ReturnType<typeof fn>, revert: () => ctx.revert() };
    },
    warn: (message, error) => console.warn(message, error),
  });
  return {
    ...motion,
    bind(options: BindOptions = {}) {
      const result = motion.bind(options);
      if (result.started) refreshSoon();
      return result;
    },
  };
}
