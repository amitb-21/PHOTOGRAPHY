import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { initScroll } from './scroll';
import { initTheme } from './theme';

/** Every page: iris theme toggle + Lenis smooth scroll (both skip motion under prefers-reduced-motion). */
initTheme();
initScroll();
// Fonts and images change layout height; keep ScrollTrigger honest.
window.addEventListener('load', () => ScrollTrigger.refresh());
