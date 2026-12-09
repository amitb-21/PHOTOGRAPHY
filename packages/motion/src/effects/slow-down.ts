import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { gsap } from 'gsap';
import { setScrollWeight } from '../scroll';
import { defineEffect } from '../registry';

gsap.registerPlugin(ScrollTrigger);

/** A touch more weight (5%) on the mouse wheel where there is something to take in. */
export const slowDown = defineEffect({
  name: 'slow-down',
  order: 130,
  init(el) {
    ScrollTrigger.create({
      trigger: el,
      start: 'top 40%',
      end: () =>
        `+=${el.parentElement?.classList.contains('pin-spacer') ? el.parentElement.offsetHeight : el.offsetHeight}`,
      onToggle: (self) => setScrollWeight(self.isActive ? 0.95 : 1),
    });
  },
});
