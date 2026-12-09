import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { qs, reducedMotion, phoneMQ } from '@studio/motion';

gsap.registerPlugin(ScrollTrigger, SplitText);

const GOLD = '#d4bc8a';

/**
 * Focus pull: autofocus hunts (blur 14 -> 3 -> 6 -> 0), brackets lock and turn gold, headline lines rise.
 * Initial blurred state is set here (JS), so without JS the hero is simply sharp and readable.
 */
export function initHero() {
  const hero = qs('.hero');
  const img = qs('.hero__img');
  const vf = qs('.vf');
  const title = qs('.hero__title');
  const readout = qs('[data-readout]');
  const rest = gsap.utils.toArray<HTMLElement>('.hero .eyebrow, .hero__sub, .hero__cta');
  if (!hero || !img || !vf || !title) return { prime() {}, play() {} };

  // Parallax on scroll (both layouts). Not part of the intro, so it's wired even for the static case below.
  if (!reducedMotion) {
    gsap.fromTo(
      img,
      { yPercent: 0 },
      {
        yPercent: 8,
        ease: 'none',
        scrollTrigger: { trigger: hero, start: 'top top', end: 'bottom top', scrub: true },
      },
    );
    if (!phoneMQ.matches) {
      const grain = qs('.hero__grain');
      if (grain) {
        gsap.to(grain, {
          x: () => gsap.utils.random(-60, 60, 1),
          y: () => gsap.utils.random(-60, 60, 1),
          duration: 0.12,
          repeat: -1,
          repeatRefresh: true,
          ease: 'steps(1)',
        });
      }
    }
  }

  let tl: gsap.core.Timeline | null = null;
  let split: SplitText | null = null;

  function arm() {
    tl?.kill();
    split?.revert();
    gsap.set(img, { filter: 'blur(14px)', scale: 1.06 });
    gsap.set(vf, { color: '#ffffff', scale: 1.28, opacity: 0.9 });
    gsap.set(rest, { autoAlpha: 0, y: 18 });
    split = SplitText.create(title, { type: 'lines', mask: 'lines', linesClass: 'hero-line' });
    gsap.set(split.lines, { yPercent: 115 });
    if (readout) readout.textContent = 'AF-C';
  }

  async function play() {
    if (reducedMotion) return;
    // SplitText measures lines: wait for the web fonts (max 1.2 s) so the breaks don't change after the swap
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1200))]);
    arm();
    tl = gsap.timeline({
      onComplete() {
        gsap.set(img, { clearProps: 'filter' });
        split?.revert(); // drop the wrapper spans once the lines are in place
      },
    });
    tl.to(img, { filter: 'blur(3px)', scale: 1.04, duration: 0.45, ease: 'power2.inOut' })
      .to(vf, { scale: 1.12, duration: 0.45, ease: 'power2.inOut' }, '<')
      .to(img, { filter: 'blur(6px)', scale: 1.05, duration: 0.35, ease: 'power2.inOut' })
      .to(vf, { x: 6, duration: 0.08, yoyo: true, repeat: 3, ease: 'none' }, '<')
      .to(img, { filter: 'blur(0px)', scale: 1, duration: 0.7, ease: 'power3.out' })
      .to(vf, { scale: 1, x: 0, duration: 0.35, ease: 'back.out(3)' }, '<')
      .to(vf, { color: GOLD, duration: 0.2 }, '<0.05')
      .call(
        () => {
          if (readout) readout.textContent = 'AF-S ● LOCK';
        },
        [],
        '<0.1',
      )
      .to(split!.lines, { yPercent: 0, duration: 0.9, stagger: 0.12, ease: 'power4.out' }, '-=0.45')
      .to(
        rest,
        {
          autoAlpha: 1,
          y: 0,
          duration: 0.7,
          stagger: 0.1,
          ease: 'power2.out',
          clearProps: 'transform,opacity,visibility',
        },
        '-=0.6',
      );
  }

  const prime = () => {
    if (!reducedMotion) arm();
  };

  return { prime, play };
}
