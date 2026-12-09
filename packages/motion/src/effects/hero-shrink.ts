import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { phoneMQ, qs, qsa } from '../lib';
import { defineEffect } from '../registry';

gsap.registerPlugin(ScrollTrigger);

/**
 * E2: the giant headline shrinks as the page moves on. On wide screens the opening holds while it does,
 * and the photograph behind pushes in; on phones it simply shrinks on its way out.
 * The element is the headline; its closest `section` is the opening.
 * Options: `fade` (selector of what fades out inside the section), `push` (selector of the picture that pushes in).
 */
export const heroShrink = defineEffect<{ fade?: string; push?: string }>({
  name: 'hero-shrink',
  order: 2,
  init(h, { fade = ':scope > .kicker, :scope > .aside', push = '[data-fly] img' }) {
    const hero = h.closest('section');
    if (!hero) return;
    const from = { scale: 1, transformOrigin: '0% 100%' };
    if (phoneMQ.matches || hero.classList.contains('bare')) {
      gsap.fromTo(h, from, {
        scale: 0.6,
        ease: 'none',
        immediateRender: false,
        scrollTrigger: { start: 0, end: 420, scrub: 0.6 },
      });
      return;
    }
    const faded = qsa(fade, hero);
    gsap
      .timeline({
        defaults: { ease: 'none' },
        scrollTrigger: { trigger: hero, start: 'top top', end: '+=80%', pin: true, scrub: 0.6 },
      })
      .fromTo(h, from, { scale: 0.42 }, 0)
      .fromTo(faded, { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.4, immediateRender: false }, 0)
      .fromTo(qs(push, hero), { scale: 1 }, { scale: 1.16 }, 0);
  },
});
