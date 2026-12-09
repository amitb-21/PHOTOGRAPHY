import { gsap } from 'gsap';
import { finePointer, reducedMotion } from '@studio/motion';

/** Viewfinder cursor over photos. Fine pointers only; the native cursor stays everywhere else. */
export function initCursor() {
  if (!finePointer || reducedMotion) return;
  const el = document.createElement('div');
  el.className = 'vf-cursor';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML =
    '<svg viewBox="0 0 84 64" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"><path d="M2 16V2h14M68 2h14v14M2 48v14h14M68 62h14V48"/></svg><span></span>';
  document.body.appendChild(el);
  const label = el.querySelector('span')!;
  const x = gsap.quickTo(el, 'x', { duration: 0.25, ease: 'power3.out' });
  const y = gsap.quickTo(el, 'y', { duration: 0.25, ease: 'power3.out' });
  let shown = false;

  const setShown = (on: boolean, text = '') => {
    if (on) label.textContent = text;
    if (on === shown) return;
    shown = on;
    document.documentElement.classList.toggle('has-vf', on);
    gsap.to(el, { opacity: on ? 1 : 0, scale: on ? 1 : 1.4, duration: 0.25, overwrite: 'auto' });
  };
  gsap.set(el, { scale: 1.4 });

  let mx = -1,
    my = -1,
    raf = 0;
  const update = () => {
    raf = 0;
    if (mx < 0) return;
    const under = document.elementFromPoint(mx, my);
    // a playing film swallows the mouse, so the frame would stay stuck on top of it
    const host = under?.tagName === 'IFRAME' ? null : under?.closest<HTMLElement>('[data-cursor]');
    const lbOpen = document.querySelector('.lb:not([hidden])');
    if (host && !lbOpen) setShown(true, host.dataset.cursor);
    else setShown(false);
  };
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return setShown(false);
    mx = e.clientX;
    my = e.clientY;
    x(mx);
    y(my);
    update();
  });
  // Page scrolls under a still mouse: re-check what is under it so the label stays right.
  window.addEventListener(
    'scroll',
    () => {
      if (!raf) raf = requestAnimationFrame(update);
    },
    { passive: true },
  );
  // pressing Play swaps the picture for the player under a mouse that has not moved
  document.addEventListener('click', () => requestAnimationFrame(update));
  document.addEventListener('pointerleave', () => {
    mx = -1;
    setShown(false);
  });
}
