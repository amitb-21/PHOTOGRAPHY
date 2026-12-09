import { qs, reducedMotion } from './lib';

const root = document.documentElement;

function current(): 'light' | 'dark' {
  const t = root.dataset.theme;
  if (t === 'light' || t === 'dark') return t;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function apply(theme: 'light' | 'dark') {
  root.dataset.theme = theme;
  try {
    localStorage.setItem('theme', theme);
  } catch {
    /* private mode: theme just won't persist */
  }
}

/** Iris toggle: the new theme opens as a circle from the button (View Transitions API). Instant fallback. */
export function bindThemeToggle(btn: HTMLElement) {
  btn.addEventListener('click', () => {
    const next = current() === 'dark' ? 'light' : 'dark';
    if (reducedMotion || typeof document.startViewTransition !== 'function') {
      apply(next);
      return;
    }
    const r = btn.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const vt = document.startViewTransition(() => apply(next));
    vt.ready
      .then(() => {
        root.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
          {
            duration: 600,
            easing: 'cubic-bezier(.23,1,.32,1)',
            pseudoElement: '::view-transition-new(root)',
          },
        );
      })
      .catch(() => {});
  });
}

/** For pages that do not use the registry: finds the toggle button itself. */
export function initTheme() {
  const btn = qs('[data-theme-toggle]');
  if (btn) bindThemeToggle(btn);
}
