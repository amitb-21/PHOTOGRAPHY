import Lenis from 'lenis';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { reducedMotion } from './lib';

gsap.registerPlugin(ScrollTrigger);

export let lenis: Lenis | null = null;

/** Share of each mouse-wheel step that is applied. Below 1 the page feels slightly heavier. */
let weight = 1;
export function setScrollWeight(value: number) {
  weight = value;
}

/** Lenis smooth scroll synced to the GSAP ticker. Off for reduced motion. */
export function initScroll() {
  if (reducedMotion) return;
  lenis = new Lenis({
    lerp: 0.09,
    anchors: true,
    virtualScroll: (data) => {
      // wheel only: a finger on glass should always track one to one
      if (data.event.type === 'wheel') data.deltaY *= weight;
      return true;
    },
  });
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
