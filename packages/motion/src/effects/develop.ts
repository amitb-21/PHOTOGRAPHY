import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { phoneMQ, qsa } from '../lib';
import { defineEffect } from '../registry';

gsap.registerPlugin(ScrollTrigger);

const UNDEVELOPED = 'brightness(2.4) sepia(1) contrast(0.55) blur(8px)';
const DEVELOPED = 'brightness(1) sepia(0) contrast(1) blur(0px)';

export interface DevelopOptions {
  /** What develops, found inside the element. Default `.grid__item`. */
  items?: string;
  /** Slow inner parallax on wide screens. Default true. */
  parallax?: boolean;
}

/** Darkroom reveal: each photo develops from overexposed, sepia and soft to sharp, a few at a time. */
export function develop(
  root: ParentNode,
  { items: selector = '.grid__item', parallax = true }: DevelopOptions = {},
) {
  const items = qsa(selector, root);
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

/** The element is a container; the photos inside it develop (they are batched together, so one effect covers them all). */
export const developEffect = defineEffect<DevelopOptions>({
  name: 'develop',
  order: 140,
  init(el, options) {
    develop(el, options);
  },
});
