import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { motion } from './index';

/** Every page: smooth scroll and the iris theme toggle (both named in the layout's markup with data-effect). */
motion.bind({ only: ['smooth-scroll', 'theme-toggle'] });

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
