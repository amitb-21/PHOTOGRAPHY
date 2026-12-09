import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { initHero } from '../motion/hero';
import { develop, initScroll, initTheme, qs, reducedMotion, scrollTop } from '@studio/motion';
import { initCarousel } from './carousel';
import { initPrints } from './prints';
import { initBooking } from './booking';
import { initLightbox } from '../motion/lightbox';
import { initCursor } from './cursor';
import { runIntro } from './intro';

gsap.registerPlugin(ScrollTrigger);

initTheme();
initScroll();
const hero = initHero();
if (!reducedMotion) develop(document);
initCarousel();
initPrints();
initBooking();
initLightbox();
initCursor();

// Shutter intro is wired last; the hero focus-pull waits for it.
void runIntro().then(() => hero.play());

qs('[data-replay-intro]')?.addEventListener('click', () => {
  scrollTop();
  void runIntro({ force: true }).then(() => hero.play());
});

// Fonts and images change layout height; keep ScrollTrigger honest.
window.addEventListener('load', () => ScrollTrigger.refresh());
