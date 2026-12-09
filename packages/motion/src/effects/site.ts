import { defineEffect } from '../registry';
import { initScroll } from '../scroll';
import { bindThemeToggle } from '../theme';

/** Lenis smooth scroll for the whole page (put it on `<body>`). Off under reduced motion. */
export const smoothScroll = defineEffect({
  name: 'smooth-scroll',
  order: -10,
  init() {
    initScroll();
  },
});

/** The iris theme toggle (put it on the button). Works under reduced motion too: it just switches at once. */
export const themeToggle = defineEffect({
  name: 'theme-toggle',
  order: -5,
  reducedMotion: 'run',
  init(button) {
    bindThemeToggle(button);
  },
});
