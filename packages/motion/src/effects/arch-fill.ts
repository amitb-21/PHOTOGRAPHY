import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { defineEffect } from '../registry';

gsap.registerPlugin(ScrollTrigger);

/** E9: an arch-shaped picture fills from the bottom up as it scrolls in. The element holds the `img`. */
export const archFill = defineEffect({
  name: 'arch-fill',
  order: 70,
  init(fig) {
    const img = fig.querySelector('img');
    if (!img) return;
    gsap.fromTo(
      img,
      { clipPath: 'inset(100% 0% 0% 0%)', scale: 1.3 },
      {
        clipPath: 'inset(0% 0% 0% 0%)',
        scale: 1,
        ease: 'none',
        scrollTrigger: { trigger: fig, start: 'top 90%', end: 'top 30%', scrub: 0.8 },
      },
    );
  },
});
