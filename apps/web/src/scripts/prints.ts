import { gsap } from 'gsap';
import { qs, qsa, reducedMotion, phoneMQ } from '@studio/motion';

/**
 * Prints on a table.
 * - Desktop (>= 768 px): draggable prints with throw/friction; "Shuffle" button is the keyboard alternative.
 * - Phone (< 768 px): a pile that spreads / stacks on tap.
 * - Reduced motion / no JS: the static wrapped layout from the CSS.
 */
export function initPrints() {
  const table = qs('[data-prints]');
  const btn = qs<HTMLButtonElement>('[data-prints-action]');
  const hint = qs('[data-prints-hint]');
  if (!table || !btn || reducedMotion) return;
  const prints = qsa('.print', table);
  let cleanup: (() => void) | null = null;
  let z = 10;

  const rand = gsap.utils.random;

  async function mountTable() {
    const [{ Draggable }, { InertiaPlugin }] = await Promise.all([
      import('gsap/Draggable'),
      import('gsap/InertiaPlugin'),
    ]);
    if (phoneMQ.matches || cleanup) return;
    gsap.registerPlugin(Draggable, InertiaPlugin);
    table!.classList.add('is-table');
    btn!.hidden = false;
    btn!.textContent = 'Shuffle prints';
    if (hint) hint.textContent = 'Pick them up and throw them. Prefer a keyboard? Use the shuffle button.';

    function layout(animate: boolean) {
      const W = table!.clientWidth;
      const H = table!.clientHeight;
      const pw = prints[0].offsetWidth;
      const ph = prints[0].offsetHeight;
      const M = 28; // keep rotated corners inside the table (rotation <= 10 deg)
      const cols = 4;
      const rows = Math.ceil(prints.length / cols);
      const order = gsap.utils.shuffle([...prints]);
      order.forEach((el, k) => {
        const c = k % cols,
          r = Math.floor(k / cols);
        const cellW = (W - pw) / (cols - 1 || 1);
        const cellH = (H - ph) / (rows - 1 || 1);
        const x = Math.max(
          M,
          Math.min(W - pw - M, c * cellW + rand(-cellW * 0.25, cellW * 0.25) + (r % 2 ? cellW * 0.2 : 0)),
        );
        const y = Math.max(M, Math.min(H - ph - M, r * cellH + rand(-cellH * 0.2, cellH * 0.2)));
        const vars = { x, y, rotation: rand(-10, 10), zIndex: ++z };
        if (animate) gsap.to(el, { ...vars, duration: 0.7, ease: 'power3.out', delay: k * 0.035 });
        else gsap.set(el, vars);
      });
    }
    layout(false);

    const drags = Draggable.create(prints, {
      type: 'x,y',
      bounds: table,
      inertia: true,
      edgeResistance: 0.6,
      allowContextMenu: true,
      onPress() {
        this.target.style.zIndex = String(++z);
        gsap.to(this.target, {
          scale: 1.05,
          rotation: `+=${rand(-2, 2)}`,
          duration: 0.2,
          ease: 'power2.out',
          filter: 'drop-shadow(0 14px 14px rgba(0,0,0,.35))',
        });
      },
      onRelease() {
        gsap.to(this.target, {
          scale: 1,
          duration: 0.3,
          ease: 'power2.out',
          filter: 'drop-shadow(0 0 0 rgba(0,0,0,0))',
          clearProps: 'filter',
        });
      },
    });

    const onShuffle = () => layout(true);
    btn!.addEventListener('click', onShuffle);

    cleanup = () => {
      btn!.removeEventListener('click', onShuffle);
      drags.forEach((d) => d.kill());
      gsap.killTweensOf(prints);
      gsap.set(prints, { clearProps: 'all' });
      table!.classList.remove('is-table');
      cleanup = null;
    };
  }

  function mountPile() {
    if (cleanup) return;
    table!.classList.add('is-pile');
    btn!.hidden = false;
    let spread = false;
    if (hint) hint.textContent = 'Tap the pile to spread the prints.';

    function place(animate: boolean) {
      const W = table!.clientWidth;
      const pw = prints[0].offsetWidth;
      const cols = 2;
      const gap = 14;
      const ph = prints[0].offsetHeight;
      const rows = Math.ceil(prints.length / cols);
      gsap.set(table, { height: spread ? rows * (ph + gap) : 360 });
      prints.forEach((el, k) => {
        const vars = spread
          ? {
              x: (k % cols) * (pw + gap) + (W - (pw * cols + gap)) / 2,
              y: Math.floor(k / cols) * (ph + gap),
              rotation: k % 2 ? 2 : -2,
            }
          : { x: (W - pw) / 2 + rand(-14, 14), y: 60 + rand(-10, 10), rotation: rand(-9, 9) };
        if (animate) gsap.to(el, { ...vars, duration: 0.6, ease: 'power3.out', delay: k * 0.03 });
        else gsap.set(el, vars);
      });
      btn!.textContent = spread ? 'Stack prints' : 'Spread prints';
      btn!.setAttribute('aria-pressed', String(spread));
    }
    gsap.set(table, { height: 360 });
    place(false);
    prints.forEach((el, k) => gsap.set(el, { zIndex: k }));

    const toggle = () => {
      spread = !spread;
      place(true);
    };
    btn!.addEventListener('click', toggle);
    table!.addEventListener('click', toggle);
    cleanup = () => {
      btn!.removeEventListener('click', toggle);
      table!.removeEventListener('click', toggle);
      gsap.killTweensOf(prints);
      gsap.set(prints, { clearProps: 'all' });
      gsap.set(table, { clearProps: 'height' });
      btn!.removeAttribute('aria-pressed');
      table!.classList.remove('is-pile');
      cleanup = null;
    };
  }

  const pick = () => {
    cleanup?.();
    if (phoneMQ.matches) mountPile();
    else void mountTable();
  };
  phoneMQ.addEventListener('change', pick);
  pick();
}
