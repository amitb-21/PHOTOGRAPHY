// The one big moment on each of the other pages. Everything here only adds movement: without the
// script, or with reduced motion, each page already shows its finished state.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { qs, qsa, reducedMotion } from './lib';

gsap.registerPlugin(ScrollTrigger);

const whileLeaving = (trigger: Element) => ({ trigger, start: 'top top', end: 'bottom top', scrub: 0.6 });

/** Portfolio: the wall's columns settle into place, then slide against each other with the scroll. */
function wall() {
  const host = qs('[data-wall]');
  if (!host) return;
  qsa('[data-wall-column]').forEach((column, i) => {
    const way = i % 2 ? -1 : 1;
    gsap.from(column, { y: way * 420, duration: 1.8, ease: 'expo.out', delay: i * 0.06 });
    gsap.to(column, { yPercent: way * -14, ease: 'none', scrollTrigger: whileLeaving(host) });
  });
}

/** Films: the two strips run in opposite directions. */
function reels() {
  const host = qs('[data-reels]');
  if (!host) return;
  qsa('[data-reel]').forEach((reel, i) => {
    const [from, to] = i ? [-34, -6] : [-6, -34];
    gsap.fromTo(reel, { xPercent: from + (i ? -12 : 12) }, { xPercent: from, duration: 2, ease: 'expo.out' });
    gsap.fromTo(
      reel,
      { xPercent: from },
      { xPercent: to, ease: 'none', immediateRender: false, scrollTrigger: whileLeaving(host) },
    );
  });
}

/** About: a lens opens from a small circle until the photograph fills the screen. */
function lens() {
  const stage = qs('[data-lens]');
  const view = qs('[data-lens-view]');
  if (!stage || !view) return;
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
      qs('[data-lens-ring]'),
      { scale: 1, autoAlpha: 1 },
      { scale: 4.4, autoAlpha: 0, ease: 'none' },
      0,
    );
}

/** Contact: the envelope opens, the invitation rises out of it, petals fall. */
function envelope() {
  const host = qs('[data-envelope]');
  const card = qs('[data-invite]');
  if (!host || !card) return;
  host.classList.add('is-sealed');
  gsap
    .timeline({ delay: 0.35, onComplete: () => host.classList.remove('is-sealed') })
    .to(qs('[data-flap]'), { rotationX: 180, duration: 0.8, ease: 'power3.inOut' })
    .from(card, { y: 260, scale: 0.86, duration: 1.2, ease: 'expo.out' }, '-=0.15')
    .to(qs('[data-pocket]'), { yPercent: 130, autoAlpha: 0, duration: 0.8, ease: 'power2.in' }, '-=1');
  void import('./petals').then(({ initPetals }) => initPetals('[data-envelope]'));
}

export function wowEffects() {
  if (reducedMotion) return;
  wall();
  reels();
  lens();
  envelope();
}
