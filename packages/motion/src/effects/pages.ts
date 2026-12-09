import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { qs, qsa } from '../lib';
import { defineEffect } from '../registry';

gsap.registerPlugin(ScrollTrigger);

const whileLeaving = (trigger: Element) => ({ trigger, start: 'top top', end: 'bottom top', scrub: 0.6 });

/** A wall of photo columns: they settle into place, then slide against each other with the scroll. Parts: `[data-wall-column]`. */
export const wall = defineEffect({
  name: 'wall',
  order: 150,
  init(host) {
    qsa('[data-wall-column]', host).forEach((column, i) => {
      const way = i % 2 ? -1 : 1;
      gsap.from(column, { y: way * 420, duration: 1.8, ease: 'expo.out', delay: i * 0.06 });
      gsap.to(column, { yPercent: way * -14, ease: 'none', scrollTrigger: whileLeaving(host) });
    });
  },
});

/** Strips that run in opposite directions. Parts: `[data-reel]`. */
export const reels = defineEffect({
  name: 'reels',
  order: 151,
  init(host) {
    qsa('[data-reel]', host).forEach((reel, i) => {
      const [from, to] = i ? [-34, -6] : [-6, -34];
      gsap.fromTo(
        reel,
        { xPercent: from + (i ? -12 : 12) },
        { xPercent: from, duration: 2, ease: 'expo.out' },
      );
      gsap.fromTo(
        reel,
        { xPercent: from },
        { xPercent: to, ease: 'none', immediateRender: false, scrollTrigger: whileLeaving(host) },
      );
    });
  },
});

/** A lens opens from a small circle until the photograph fills the screen. `data-effect-options` or `data-lens="x% y%"` sets the centre. Parts: `[data-lens-view]`, `[data-lens-ring]`. */
export const lens = defineEffect({
  name: 'lens',
  order: 152,
  init(stage) {
    const view = qs('[data-lens-view]', stage);
    if (!view) return;
    stage.classList.add('is-lens');
    const spot = stage.dataset.lens || '50% 40%';
    const tl = gsap.timeline({
      scrollTrigger: { trigger: stage, start: 'top top', end: '+=110%', pin: true, scrub: 0.6 },
    });
    tl.fromTo(
      view,
      { clipPath: `circle(20% at ${spot})` },
      { clipPath: `circle(105% at ${spot})`, ease: 'none' },
    )
      .fromTo(view.querySelector('img'), { scale: 1.08 }, { scale: 1, ease: 'none' }, 0)
      .fromTo(
        qs('[data-lens-ring]', stage),
        { scale: 1, autoAlpha: 1 },
        { scale: 4.4, autoAlpha: 0, ease: 'none' },
        0,
      );
  },
});
