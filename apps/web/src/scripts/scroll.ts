import Lenis from 'lenis';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { reducedMotion } from './lib';

gsap.registerPlugin(ScrollTrigger);

export let lenis: Lenis | null = null;

/** Lenis smooth scroll synced to the GSAP ticker. Off for reduced motion. */
export function initScroll() {
  if (reducedMotion) return;
  lenis = new Lenis({ lerp: 0.09, anchors: true });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis!.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}

export function lockScroll() {
  if (lenis) lenis.stop();
  else document.documentElement.style.overflow = 'hidden';
}
export function unlockScroll() {
  if (lenis) lenis.start();
  else document.documentElement.style.overflow = '';
}
export function scrollTop() {
  if (lenis) lenis.scrollTo(0, { immediate: true, force: true });
  else window.scrollTo(0, 0);
}
