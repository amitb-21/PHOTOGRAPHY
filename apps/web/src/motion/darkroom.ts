import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { qsa, reducedMotion, phoneMQ } from './lib';

gsap.registerPlugin(ScrollTrigger);

const UNDEVELOPED = 'brightness(2.4) sepia(1) contrast(0.55) blur(8px)';
const DEVELOPED = 'brightness(1) sepia(0) contrast(1) blur(0px)';

/** Darkroom reveal: each photo develops from overexposed/sepia/soft to sharp, staggered. Inner parallax on desktop. */
export function initDarkroom({ selector = '.grid__item', parallax = true } = {}) {
  if (reducedMotion) return;
  const items = qsa(selector);
  const imgs = items.map((el) => el.querySelector('img')!).filter(Boolean);

  gsap.set(imgs, { filter: UNDEVELOPED });
  ScrollTrigger.batch(imgs, {
    start: 'top 94%',
    once: true,
    batchMax: 4,
    onEnter: (batch) =>
      gsap.to(batch, {
        filter: DEVELOPED,
        duration: 1.1,
        stagger: 0.09,
        ease: 'power2.out',
        overwrite: true,
        onComplete() {
          gsap.set(batch, { clearProps: 'filter' });
        },
      }),
  });

  if (parallax && !phoneMQ.matches) {
    items.forEach((fig) => {
      const img = fig.querySelector('img');
      if (!img) return;
      gsap.set(img, { scale: 1.14 });
      gsap.fromTo(
        img,
        { yPercent: -5 },
        {
          yPercent: 5,
          ease: 'none',
          scrollTrigger: { trigger: fig, start: 'top bottom', end: 'bottom top', scrub: true },
        },
      );
    });
  }
}
