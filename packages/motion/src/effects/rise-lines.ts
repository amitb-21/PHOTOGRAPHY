import { gsap } from 'gsap';
import { SplitText } from 'gsap/SplitText';
import { defineEffect } from '../registry';

gsap.registerPlugin(SplitText);

/** Headline lines rise one after another. Options: `delay` (ms to wait before starting, default 0). */
export const riseLines = defineEffect<{ delay?: number }>({
  name: 'rise-lines',
  order: 1,
  init(el, { delay = 0 }) {
    gsap.set(el, { autoAlpha: 0 });
    return {
      async play() {
        if (delay) await new Promise((r) => setTimeout(r, delay)); // the picture gets a moment to itself
        await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1200))]);
        // SplitText counts a line break even when CSS hides it, which showed extra lines mid-animation
        const original = el.innerHTML;
        el.querySelectorAll('br').forEach((br) => {
          if (getComputedStyle(br).display === 'none') br.replaceWith(' ');
        });
        const split = SplitText.create(el, { type: 'lines' });
        gsap.set(el, { autoAlpha: 1 });
        gsap.from(split.lines, {
          yPercent: 60,
          autoAlpha: 0,
          duration: 1.1,
          stagger: 0.14,
          ease: 'expo.out',
          onComplete: () => {
            split.revert();
            el.innerHTML = original;
          },
        });
      },
    };
  },
});
