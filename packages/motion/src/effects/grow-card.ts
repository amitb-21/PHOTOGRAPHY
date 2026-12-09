import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { defineEffect } from '../registry';

gsap.registerPlugin(ScrollTrigger);

/** E7 on a list of films: each one opens from a rounded card as it comes up the screen. */
export const growCard = defineEffect({
  name: 'grow-card',
  order: 55,
  init(el) {
    gsap.fromTo(
      el,
      { clipPath: 'inset(8% 8% 8% 8% round 20px)' },
      {
        clipPath: 'inset(0% 0% 0% 0% round 0px)',
        ease: 'none',
        scrollTrigger: { trigger: el, start: 'top 95%', end: 'top 35%', scrub: 0.6 },
      },
    );
  },
});
