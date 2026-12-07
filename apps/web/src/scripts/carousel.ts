import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { qs, qsa, reducedMotion } from '../motion/lib';

gsap.registerPlugin(ScrollTrigger);

const KEY_DURATION = 0.25;
const ARC_MQ = window.matchMedia('(min-width: 768px)');

/**
 * Curved arc carousel (CSS 3D). Default markup is a flat scroll-snap row (phones, reduced motion, no JS).
 * On >= 768 px without reduced motion it upgrades to an arc: drag with inertia, snap, arrow keys, scroll drift.
 */
export function initCarousel() {
  const root = qs('[data-carousel]');
  const track = qs('.carousel__track', root ?? document);
  const status = qs('[data-carousel-status]');
  if (!root || !track || reducedMotion) return;
  const cards = qsa('.card', track);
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
    const n = cards.length;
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
        const el = cards[i];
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
        cards.forEach((c, i) =>
          i === idx ? c.setAttribute('aria-current', 'true') : c.removeAttribute('aria-current'),
        );
        if (status) status.textContent = `${cards[idx].getAttribute('aria-label')}, ${idx + 1} of ${n}`;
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
      onClick(e: Event) {
        const card = (e.target as HTMLElement).closest<HTMLElement>('.card');
        if (card) goTo(Math.round(pos) + Math.round(wrap(cards.indexOf(card) - pos)));
      },
    })[0];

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
      '<button type="button" aria-label="Previous wedding"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
      '<button type="button" aria-label="Next wedding"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M9 5l7 7-7 7" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></button>';
    root!.appendChild(nav);
    const [prev, next] = nav.querySelectorAll('button');
    prev.addEventListener('click', () => step(-1));
    next.addEventListener('click', () => step(1));
    track!.addEventListener(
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
        drift = (self.progress - 0.5) * 0.7;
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
      cards.forEach((c) => {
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
