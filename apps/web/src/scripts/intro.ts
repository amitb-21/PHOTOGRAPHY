import { gsap } from 'gsap';
import { phoneMQ, reducedMotion } from '../motion/lib';
import { lockScroll, scrollTop, unlockScroll } from '../motion/scroll';

const KEY = 'intro-seen';
const SLATS = 7;
/** One soft flash, never brighter than 30% white (DECISIONS.md: motion). Not created at all under reduced motion. */
const FLASH_MAX = 0.3;
/** Hard limit in real time. The timeline only advances on animation frames, and a starved browser may not send any. */
const MAX_MS = 3000;

declare global {
  interface Window {
    __introTaken?: boolean;
  }
}

function seen() {
  try {
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}
function markSeen() {
  try {
    sessionStorage.setItem(KEY, '1');
  } catch {
    /* ignore */
  }
}

/**
 * Shutter intro: viewfinder brackets + readouts, focal-plane slats open, soft flash. ~1.5 s (shorter on phones),
 * skippable (button, click, Esc), once per session. Resolves when the page is ready for the hero to play.
 * Never runs under prefers-reduced-motion.
 */
export function runIntro({ force = false } = {}): Promise<void> {
  const cover = document.getElementById('intro-cover');
  if (reducedMotion || (!force && seen())) {
    cover?.remove();
    return Promise.resolve();
  }
  window.__introTaken = true;
  markSeen();

  const root = cover ?? document.createElement('div');
  root.id = 'intro-cover';
  root.className = 'intro';
  root.removeAttribute('style');
  root.removeAttribute('aria-hidden'); // it holds the focusable Skip button; decorative children are aria-hidden individually
  root.setAttribute('role', 'presentation');
  root.innerHTML = `
    <div class="intro__slats" aria-hidden="true">${Array.from({ length: SLATS }, () => '<i></i>').join('')}</div>
    <svg class="intro__vf" viewBox="0 0 400 260" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="square">
        <path d="M12 52V12h40" /><path d="M348 12h40v40" /><path d="M12 208v40h40" /><path d="M348 248h40v-40" />
        <path d="M190 130h20M200 120v20" stroke-width="1.5" />
      </g>
    </svg>
    <p class="intro__readout" aria-hidden="true"><span>f/1.8</span><span>1/250</span><span>ISO 200</span></p>
    <div class="intro__flash" aria-hidden="true"></div>
    <button class="intro__skip" type="button">Skip intro</button>`;
  if (!root.parentNode) document.body.appendChild(root);

  injectStyles();
  lockScroll();
  scrollTop();

  const slats = Array.from(root.querySelectorAll<HTMLElement>('.intro__slats i'));
  const vf = root.querySelector('.intro__vf')!;
  const reads = Array.from(root.querySelectorAll('.intro__readout span'));
  const flash = root.querySelector('.intro__flash')!;
  const skip = root.querySelector<HTMLButtonElement>('.intro__skip')!;
  const mid = (SLATS - 1) / 2;

  return new Promise<void>((resolve) => {
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(cap);
      window.removeEventListener('keydown', onKey);
      tl.kill();
      root.remove();
      unlockScroll();
      resolve();
    };

    const cap = window.setTimeout(done, MAX_MS);
    const tl = gsap.timeline({ onComplete: done });
    // Readouts and brackets appear
    tl.from(vf, { scale: 1.35, opacity: 0, duration: 0.45, ease: 'power3.out' })
      .from(reads, { opacity: 0, y: 8, duration: 0.25, stagger: 0.1, ease: 'power2.out' }, 0.1)
      // AF lock: brackets squeeze and turn gold
      .to(vf, { scale: 0.94, color: '#d4bc8a', duration: 0.2, ease: 'power2.inOut' }, 0.55)
      .to(vf, { scale: 1, duration: 0.15, ease: 'back.out(4)' })
      // Shutter: flash, then slats open from the centre outward
      .to(flash, { opacity: FLASH_MAX, duration: 0.07, ease: 'none' }, 0.88)
      .to(flash, { opacity: 0, duration: 0.3, ease: 'power2.out' })
      .to(
        slats,
        {
          scaleY: 0,
          duration: 0.42,
          ease: 'power3.inOut',
          stagger: { each: 0.05, from: 'center' },
          transformOrigin: (i: number) => (i < mid ? '50% 0%' : i > mid ? '50% 100%' : '50% 50%'),
        },
        0.92,
      )
      .to([vf, ...reads], { opacity: 0, duration: 0.2 }, 0.92);
    if (phoneMQ.matches) tl.timeScale(1.3);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') done();
    };
    window.addEventListener('keydown', onKey);
    root.addEventListener('click', done);
    skip.focus({ preventScroll: true });
  });
}

let styled = false;
function injectStyles() {
  if (styled) return;
  styled = true;
  const s = document.createElement('style');
  s.textContent = `
  .intro{position:fixed;inset:0;z-index:1000;background:transparent;color:#fff;display:grid;place-items:center;cursor:pointer}
  .intro__slats{position:absolute;inset:0;display:flex;flex-direction:column}
  .intro__slats i{flex:1;background:#0a0a0b;border-bottom:1px solid rgba(212,188,138,.18);will-change:transform}
  .intro__vf{position:relative;width:min(56vw,460px);aspect-ratio:400/260;color:#fff}
  .intro__readout{position:absolute;left:0;right:0;bottom:18vh;margin:0 auto;display:flex;justify-content:center;gap:clamp(14px,4vw,36px);
    font:500 .85rem/1 var(--font-body);letter-spacing:.18em;text-transform:uppercase;font-variant-numeric:tabular-nums;max-width:none}
  .intro__flash{position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none}
  .intro__skip{position:absolute;right:clamp(16px,3vw,40px);bottom:clamp(16px,3vw,32px);min-height:44px;padding:0 18px;border-radius:999px;
    border:1px solid rgba(255,255,255,.35);background:transparent;color:#fff;font:500 .85rem var(--font-body);cursor:pointer}
  .intro__skip:focus-visible{outline:2px solid #d4bc8a;outline-offset:3px}`;
  document.head.appendChild(s);
}
