import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { qs } from '../motion/lib';
import { initTheme } from '../motion/theme';
import { initScroll, scrollTop } from '../motion/scroll';
import { initHero } from '../motion/hero';
import { initDarkroom } from '../motion/darkroom';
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
initDarkroom();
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
