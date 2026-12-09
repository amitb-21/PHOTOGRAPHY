import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { phoneMQ } from '../lib';
import { defineEffect } from '../registry';

gsap.registerPlugin(ScrollTrigger);

/**
 * E5: headings arrive tilted and straighten as you scroll; the turn ends well up the screen so it is
 * plainly seen. Only headings: tilting a whole colour band slid it over the section above.
 * Every other heading tilts the other way (by its position among the page's tilted headings).
 */
export const tilted = defineEffect({
  name: 'tilted',
  order: 30,
  init(el, _options, { index }) {
    const angle = phoneMQ.matches ? 7 : 9;
    const flip = index % 2 ? -1 : 1;
    gsap.fromTo(
      el,
      { rotation: angle * flip, y: 60 },
      {
        rotation: 0,
        y: 0,
        ease: 'none',
        transformOrigin: flip > 0 ? '0% 0%' : '100% 0%',
        scrollTrigger: { trigger: el, start: 'top 95%', end: 'top 30%', scrub: 0.5 },
      },
    );
  },
});
