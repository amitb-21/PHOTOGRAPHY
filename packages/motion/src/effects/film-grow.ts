import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { phoneMQ, qs } from '../lib';
import { defineEffect } from '../registry';

gsap.registerPlugin(ScrollTrigger);

/**
 * E7: the film opens from a rounded card to the whole screen, then rests there a moment. The element is the section.
 * Options: `screen` (selector of what opens, default `[data-film-screen]`), `hint` (default `[data-film-hint]`).
 */
export const filmGrow = defineEffect<{ screen?: string; hint?: string }>({
  name: 'film-grow',
  order: 50,
  init(section, { screen: screenSel = '[data-film-screen]', hint: hintSel = '[data-film-hint]' }) {
    const screen = qs(screenSel, section);
    if (!screen) return;
    section.classList.add('is-grow');
    const phone = phoneMQ.matches;
    const tl = gsap.timeline({
      scrollTrigger: phone
        ? { trigger: section, start: 'top 80%', end: 'top 10%', scrub: 0.6 }
        : { trigger: section, start: 'top top', end: '+=160%', scrub: 0.8, pin: true },
    });
    tl.fromTo(
      screen,
      { clipPath: phone ? 'inset(10% 7% 10% 7% round 20px)' : 'inset(18% 22% 18% 22% round 20px)' },
      { clipPath: 'inset(0% 0% 0% 0% round 0px)', ease: 'none', duration: 1 },
    );
    const hint = qs(hintSel, screen);
    // the last stretch of the pin holds the full screen
    if (!phone && hint) {
      tl.fromTo(hint, { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: 0.2 }, 0.95).to(
        {},
        { duration: 0.3 },
      );
    }
  },
});
