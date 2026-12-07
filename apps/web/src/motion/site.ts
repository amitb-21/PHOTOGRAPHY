import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { initScroll } from './scroll';
import { initTheme } from './theme';

/** Every page: iris theme toggle + Lenis smooth scroll (both skip motion under prefers-reduced-motion). */
initTheme();
initScroll();

// Cover-to-story: name only the clicked card's picture, so the browser morphs it into the story's cover
// (cross-document view transition; browsers without it simply open the page).
document.addEventListener('click', (e) => {
  const img = (e.target as HTMLElement).closest('a.story-card')?.querySelector('img');
  if (!img || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
  document
    .querySelectorAll<HTMLElement>('.story-card img, .story-cover img')
    .forEach((el) => (el.style.viewTransitionName = 'none'));
  img.style.viewTransitionName = 'story-cover';
});
// Fonts and images change layout height; keep ScrollTrigger honest.
window.addEventListener('load', () => ScrollTrigger.refresh());
