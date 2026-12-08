import { gsap } from 'gsap';
import { qs, qsa, reducedMotion } from './lib';
import { lockScroll, unlockScroll } from './scroll';

const KEY_TOTAL = 0.25; // key-triggered transitions never exceed ~0.25 s (DECISIONS.md: motion)

type FlipPlugin = typeof import('gsap/Flip').Flip;

/** Thumbnail -> full view expands from the clicked photo (GSAP Flip.fit). Swipe, arrow keys, Esc. */
export function initLightbox() {
  const lb = qs('[data-lightbox]');
  const items = qsa<HTMLAnchorElement>('.grid__item');
  if (!lb || !items.length) return;

  // Photos come from the page: each .grid__item is a link to the full image (href, or data-full) wrapping an <img>
  // with width/height. data-title is the caption prefix. Works with any gallery that uses this markup.
  const shots = items.map((a) => {
    const im = a.querySelector('img');
    return {
      src: a.dataset.full ?? a.getAttribute('href') ?? im?.currentSrc ?? '',
      w: Number(im?.getAttribute('width')) || 3,
      h: Number(im?.getAttribute('height')) || 2,
      alt: im?.alt ?? '',
      title: a.dataset.title ?? '',
    };
  });

  const frame = qs('.lb__frame', lb)!;
  const img = qs<HTMLImageElement>('.lb__img', lb)!;
  const bg = qs('.lb__bg', lb)!;
  const stage = qs('.lb__stage', lb)!;
  const cap = qs('.lb__cap', lb)!;
  const controls = qsa('.lb__btn, .lb__cap', lb);
  const closeBtn = qs('.lb__close', lb)!;
  const prevBtn = qs('.lb__prev', lb)!;
  const nextBtn = qs('.lb__next', lb)!;

  let Flip: FlipPlugin | null = null;
  let index = 0;
  let isOpen = false;
  // 'opening' and 'nav' can be interrupted (Esc / next always respond); 'closing' ignores repeats.
  let anim: 'idle' | 'opening' | 'nav' | 'closing' = 'idle';
  let opener: HTMLElement | null = null;
  // other ways in, e.g. a contact sheet: <a data-open="3"> shows the fourth photo
  const extras = qsa<HTMLAnchorElement>('[data-open]');
  let fromExtra = false;

  async function loadFlip() {
    if (Flip) return Flip;
    const mod = await import('gsap/Flip');
    gsap.registerPlugin(mod.Flip);
    Flip = mod.Flip;
    return Flip;
  }

  function fit() {
    const p = shots[index];
    const maxW = innerWidth * (innerWidth < 700 ? 0.96 : 0.84);
    const maxH = innerHeight * 0.82;
    const s = Math.min(maxW / p.w, maxH / p.h);
    frame.style.width = `${Math.round(p.w * s)}px`;
    frame.style.height = `${Math.round(p.h * s)}px`;
  }

  function show(i: number) {
    index = (i + shots.length) % shots.length;
    const p = shots[index];
    img.src = p.src;
    img.alt = p.alt;
    cap.textContent = `${p.title ? `${p.title} · ` : ''}${index + 1} / ${shots.length}`;
    fit();
  }

  async function open(i: number, from: HTMLElement) {
    if (isOpen || anim !== 'idle') return;
    anim = 'opening';
    opener = from;
    isOpen = true;
    lb!.hidden = false;
    lockScroll();
    // so the browser's (and the phone's) Back button closes the viewer instead of leaving the page
    history.pushState({ lightbox: true }, '');
    show(i);
    closeBtn.focus({ preventScroll: true });

    if (reducedMotion) {
      anim = 'idle';
      return;
    }
    const F = await loadFlip();
    if (!isOpen) return; // closed while Flip was loading
    gsap.set(bg, { opacity: 0 });
    gsap.set(controls, { opacity: 0 });
    gsap.set(frame, { clearProps: 'transform' });
    F.fit(frame, from, { scale: true });
    gsap.to(bg, { opacity: 1, duration: 0.3, ease: 'power2.out' });
    gsap.to(controls, { opacity: 1, duration: 0.25, delay: 0.2, ease: 'power2.out' });
    gsap.to(frame, {
      x: 0,
      y: 0,
      scaleX: 1,
      scaleY: 1,
      duration: 0.55,
      ease: 'expo.out',
      onComplete: () => {
        anim = 'idle';
        gsap.set(frame, { clearProps: 'transform' });
      },
    });
  }

  function finishClose() {
    lb!.hidden = true;
    isOpen = false;
    anim = 'idle';
    gsap.set([frame, bg, ...controls], { clearProps: 'all' });
    unlockScroll();
    opener?.focus({ preventScroll: true });
  }

  async function close(viaKey = false) {
    if (!isOpen || anim === 'closing') return;
    // Interrupt whatever is running (opening or a slide) and close from the current state
    gsap.killTweensOf([frame, bg, ...controls]);
    anim = 'closing';
    if (history.state?.lightbox) history.back(); // drop the entry added by open()
    const target = (fromExtra && extras.find((a) => Number(a.dataset.open) === index)) || items[index]!;
    const r = target.getBoundingClientRect();
    const onScreen = r.bottom > 0 && r.top < innerHeight;
    opener = target;
    if (reducedMotion) return finishClose();
    const F = await loadFlip();
    gsap.set(frame, { clearProps: 'opacity' });
    gsap.to([bg, ...controls], { opacity: 0, duration: viaKey ? 0.2 : 0.3, ease: 'power2.out' });
    if (onScreen) {
      F.fit(frame, target, {
        scale: true,
        duration: viaKey ? KEY_TOTAL : 0.45,
        ease: 'power3.inOut',
        onComplete: finishClose,
      });
    } else {
      gsap.to(frame, {
        opacity: 0,
        scale: 0.96,
        duration: 0.25,
        ease: 'power2.out',
        onComplete: finishClose,
      });
    }
  }

  function go(dir: 1 | -1, viaKey = false) {
    if (!isOpen || anim === 'closing' || anim === 'nav') return;
    if (anim === 'opening') {
      // Don't make people wait for the opening flight: land it, then move on
      gsap.killTweensOf([frame, bg, ...controls]);
      gsap.set(frame, { clearProps: 'transform' });
      gsap.set([bg, ...controls], { opacity: 1 });
      anim = 'idle';
    }
    if (reducedMotion) return show(index + dir);
    anim = 'nav';
    // Exit is quicker and subtler than the enter (small fixed offset, ease-out both ways)
    gsap.to(frame, {
      x: -24 * dir,
      opacity: 0,
      duration: viaKey ? 0.09 : 0.15,
      ease: 'power2.out',
      onComplete() {
        show(index + dir);
        gsap.fromTo(
          frame,
          { x: 24 * dir, opacity: 0 },
          {
            x: 0,
            opacity: 1,
            duration: viaKey ? KEY_TOTAL - 0.09 : 0.25,
            ease: 'power2.out',
            onComplete: () => {
              anim = 'idle';
              gsap.set(frame, { clearProps: 'transform,opacity' });
            },
          },
        );
      },
    });
  }

  items.forEach((a, i) =>
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return; // let "open in new tab" work
      e.preventDefault();
      fromExtra = false;
      void open(i, a);
    }),
  );
  extras.forEach((a) =>
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      fromExtra = true;
      void open(Number(a.dataset.open), a);
    }),
  );
  closeBtn.addEventListener('click', () => void close(false));
  prevBtn.addEventListener('click', () => go(-1));
  nextBtn.addEventListener('click', () => go(1));
  bg.addEventListener('click', () => void close());
  stage.addEventListener('click', (e) => {
    if (e.target === stage) void close();
  });

  addEventListener('popstate', () => void close());

  document.addEventListener('keydown', (e) => {
    if (!isOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      void close(true);
    } else if (e.key === 'ArrowRight') go(1, true);
    else if (e.key === 'ArrowLeft') go(-1, true);
    else if (e.key === 'Tab') {
      const f = [closeBtn, prevBtn, nextBtn];
      const at = f.indexOf(document.activeElement as HTMLElement);
      const nextIdx = e.shiftKey ? (at <= 0 ? f.length - 1 : at - 1) : (at + 1) % f.length;
      e.preventDefault();
      f[nextIdx].focus();
    }
  });

  // Swipe
  let sx = 0,
    sy = 0,
    tracking = false;
  stage.addEventListener('pointerdown', (e) => {
    sx = e.clientX;
    sy = e.clientY;
    tracking = true;
  });
  stage.addEventListener('pointerup', (e) => {
    if (!tracking) return;
    tracking = false;
    const dx = e.clientX - sx,
      dy = e.clientY - sy;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) go(dx < 0 ? 1 : -1);
  });
  stage.addEventListener('pointercancel', () => {
    tracking = false;
  });
  addEventListener('resize', () => {
    if (isOpen && anim === 'idle') fit();
  });
}
