import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { qs, qsa, reducedMotion } from '@studio/motion';

gsap.registerPlugin(ScrollTrigger);

const KEY_DURATION = 0.25;
const ARC_MQ = window.matchMedia('(min-width: 768px)');

/**
 * Curved arc carousel (CSS 3D). Default markup is a flat scroll-snap row (phones, reduced motion, no JS).
 * On >= 768 px without reduced motion it upgrades to an arc: drag with inertia, snap, arrow keys, scroll drift.
 */
export function initCarousel(host?: HTMLElement) {
  const root = host ?? qs('[data-carousel]');
  const track = qs('.carousel__track', root ?? document);
  const status = qs('[data-carousel-status]');
  if (!root || !track || reducedMotion) return;
  const cards = qsa('.card', track);
  if (cards.length < 3) return;
  const noun = root.dataset.noun ?? 'wedding';
  const nameOf = (c: HTMLElement) =>
    c.getAttribute('aria-label') ?? c.querySelector('h3')?.textContent?.trim() ?? '';
  let teardown: (() => void) | null = null;

  async function mount() {
    const [{ Draggable }, { InertiaPlugin }] = await Promise.all([
      import('gsap/Draggable'),
      import('gsap/InertiaPlugin'),
    ]);
    if (!ARC_MQ.matches || teardown) return;
    gsap.registerPlugin(Draggable, InertiaPlugin);

    track!.scrollLeft = 0;
    root!.classList.add('is-arc');
    // An endless ring needs about eight places, so no card jumps across in sight. With fewer ring,
    // copies fill the gap; they are hidden from screen readers and the Tab key.
    const real = cards.length;
    const copies: HTMLElement[] = [];
    for (let k = 0; real < 7 && real + copies.length < 8; k++) {
      const copy = cards[k % real]!.cloneNode(true) as HTMLElement;
      copy.setAttribute('aria-hidden', 'true');
      copy.querySelectorAll('a, button').forEach((el) => el.setAttribute('tabindex', '-1'));
      track!.appendChild(copy);
      copies.push(copy);
    }
    const ring = [...cards, ...copies];
    // cards waiting past the edges are never "near the screen", so lazy loading would show them late
    ring.forEach((c) => c.querySelectorAll('img').forEach((img) => (img.loading = 'eager')));
    const n = ring.length;
    const aborter = new AbortController();
    const dummy = document.createElement('div');
    let spacing = 0;
    let pos = 0; // fractional index at the centre
    let drift = 0;
    let active = -1;

    // Looping ring: pos is unbounded, each card sits at its wrapped offset from the centre.
    const wrap = (d: number) => ((((d + n / 2) % n) + n) % n) - n / 2;

    function measure() {
      spacing = Math.max(150, Math.min(300, track!.clientWidth * 0.24));
    }

    function render() {
      const p = pos + drift;
      for (let i = 0; i < n; i++) {
        const d = wrap(i - p);
        const a = Math.abs(d);
        const el = ring[i];
        if (a > 4.4) {
          el.style.visibility = 'hidden';
          continue;
        }
        el.style.visibility = '';
        const x = d * spacing;
        const y = d * d * 14;
        const z = -a * 90;
        const rz = d * 6;
        const ry = -d * 9;
        const s = 1 - Math.min(a, 3) * 0.05;
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${z.toFixed(1)}px) rotateY(${ry.toFixed(2)}deg) rotateZ(${rz.toFixed(2)}deg) scale(${s.toFixed(3)})`;
        el.style.zIndex = String(100 - Math.round(a * 10));
        el.style.opacity = String(Math.max(0.35, 1 - a * 0.2).toFixed(2));
      }
      const idx = ((Math.round(pos) % n) + n) % n;
      if (idx !== active) {
        active = idx;
        ring.forEach((c, i) =>
          i === idx ? c.setAttribute('aria-current', 'true') : c.removeAttribute('aria-current'),
        );
        if (status) status.textContent = `${nameOf(ring[idx]!)}, ${(idx % real) + 1} of ${real}`;
      }
    }

    const sync = () => {
      pos = -(gsap.getProperty(dummy, 'x') as number) / spacing;
      render();
    };

    measure();
    gsap.set(dummy, { x: 0 });

    const drag = Draggable.create(dummy, {
      type: 'x',
      trigger: track as Element,
      inertia: true,
      minimumMovement: 5,
      allowContextMenu: true,
      snap: { x: (v: number) => Math.round(v / spacing) * spacing },
      onDrag: sync,
      onThrowUpdate: sync,
    })[0];

    const bring = (card: HTMLElement, duration?: number) =>
      goTo(Math.round(pos) + Math.round(wrap(ring.indexOf(card) - pos)), duration);
    // A click on a side card brings it to the middle; only the middle one follows its link.
    track!.addEventListener(
      'click',
      (e) => {
        const card = (e.target as HTMLElement).closest<HTMLElement>('.card');
        if (!card || card.getAttribute('aria-current') === 'true') return;
        e.preventDefault();
        e.stopPropagation();
        bring(card);
      },
      { capture: true, signal: aborter.signal },
    );
    // Tabbing to a card turns the arc to it, so the focused link is never off to the side.
    track!.addEventListener(
      'focusin',
      (e) => {
        const card = (e.target as HTMLElement).closest<HTMLElement>('.card');
        if (card?.matches(':has(:focus-visible)')) bring(card, KEY_DURATION);
      },
      { signal: aborter.signal },
    );

    // Pointer/buttons settle in 0.6 s; arrow keys are capped at 0.25 s (DECISIONS.md: motion)
    function goTo(i: number, duration = 0.6) {
      gsap.to(dummy, {
        x: -i * spacing,
        duration,
        ease: 'power3.out',
        overwrite: true,
        onUpdate: sync,
        onComplete: () => drag.update(),
      });
    }
    const step = (dir: number, duration?: number) => goTo(Math.round(pos) + dir, duration);

    // Prev/next buttons (keyboard + pointer alternative to dragging)
    const nav = document.createElement('div');
    nav.className = 'carousel__nav';
    nav.innerHTML =
      `<button type="button" aria-label="Previous ${noun}"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></button>` +
      `<button type="button" aria-label="Next ${noun}"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M9 5l7 7-7 7" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
    root!.appendChild(nav);
    const [prev, next] = nav.querySelectorAll('button');
    prev.addEventListener('click', () => step(-1));
    next.addEventListener('click', () => step(1));
    // on the whole carousel, so the arrow keys also work from the two buttons
    root!.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          step(1, KEY_DURATION);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          step(-1, KEY_DURATION);
        }
      },
      { signal: aborter.signal },
    );

    // Slight scroll-linked drift
    const st = ScrollTrigger.create({
      trigger: root!,
      start: 'top bottom',
      end: 'bottom top',
      scrub: true,
      onUpdate: (self) => {
        drift = (self.progress - 0.5) * 0.4;
        render();
      },
    });

    function onResize() {
      measure();
      const idx = Math.round(pos);
      gsap.set(dummy, { x: -idx * spacing });
      drag.update();
      sync();
    }
    addEventListener('resize', onResize, { signal: aborter.signal });

    render();

    teardown = () => {
      aborter.abort();
      st.kill();
      drag.kill();
      gsap.killTweensOf(dummy);
      nav.remove();
      root!.classList.remove('is-arc');
      copies.forEach((c) => c.remove());
      ring.forEach((c) => {
        c.removeAttribute('style');
        c.removeAttribute('aria-current');
      });
      teardown = null;
    };
  }

  const check = () => {
    if (ARC_MQ.matches) void mount();
    else teardown?.();
  };
  ARC_MQ.addEventListener('change', check);
  check();
}
