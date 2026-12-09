import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { qsa } from '../lib';
import { defineEffect } from '../registry';

gsap.registerPlugin(ScrollTrigger);

/**
 * E8: each row is tied to the scroll: scrolling down draws the hairline and brings in number, name,
 * words and photo; scrolling back up takes them away again. The window is shorter than a row, so they
 * go one at a time. The element is the list; its `li` rows animate (the CSS reads `--draw`).
 */
export const lineDraw = defineEffect({
  name: 'line-draw',
  order: 60,
  init(list) {
    qsa(':scope > li', list).forEach((li) => {
      const parts = Array.from(li.children);
      gsap.set(li, { '--draw': 0 });
      gsap.set(parts, { autoAlpha: 0, y: 36 });
      gsap
        .timeline({ scrollTrigger: { trigger: li, start: 'top 92%', end: 'top 52%', scrub: 1.4 } })
        .to(li, { '--draw': 1, duration: 0.8, ease: 'power2.out' })
        .to(parts, { autoAlpha: 1, y: 0, duration: 0.6, stagger: 0.14, ease: 'power2.out' }, 0.15);
    });
  },
});
