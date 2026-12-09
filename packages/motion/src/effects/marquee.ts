import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { defineEffect } from '../registry';

gsap.registerPlugin(ScrollTrigger);

/** E4: endless sideways band. It follows the way you scroll, and stops under the pointer. The element is the track. */
export const marquee = defineEffect({
  name: 'marquee',
  order: 20,
  init(track) {
    // each half of the loop must be wider than any screen: repeat the names until a half holds eight
    const names = [...track.children];
    const sets = Math.ceil(8 / names.length) * 2;
    for (let i = 1; i < sets; i++) {
      for (const name of names) {
        const copy = name.cloneNode(true) as HTMLElement;
        copy.setAttribute('aria-hidden', 'true');
        copy.querySelectorAll('img').forEach((img) => (img.loading = 'eager'));
        track.append(copy);
      }
    }
    track.classList.add('is-running');
    // the same pace however many names there are
    const duration = track.scrollWidth / 2 / 65;
    const run = gsap.to(track, { xPercent: -50, duration, ease: 'none', repeat: -1 });
    run.totalTime(duration * 500); // room to run backwards
    let way = 1;
    let held = false;
    const pace = (timeScale: number) => gsap.to(run, { timeScale, duration: 0.6, overwrite: true });
    track.addEventListener('pointerenter', () => {
      held = true;
      pace(0);
    });
    track.addEventListener('pointerleave', () => {
      held = false;
      pace(way);
    });
    ScrollTrigger.create({
      trigger: track,
      start: 'top bottom',
      end: 'bottom top',
      onToggle: (st) => run.paused(!st.isActive),
      onUpdate: (st) => {
        way = st.direction;
        if (held) return;
        // scrolling hurries it along, then it settles back
        run.timeScale(way * (1 + Math.min(5, Math.abs(st.getVelocity()) / 400)));
        pace(way);
      },
    });
  },
});
