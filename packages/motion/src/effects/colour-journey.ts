import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { gsap } from 'gsap';
import { qsa } from '../lib';
import { defineEffect } from '../registry';

gsap.registerPlugin(ScrollTrigger);

/**
 * E15: the day passes as you read. Sections name their hour (`data-hour`); the page takes the hour of the
 * last one to reach mid-screen. Dusk and night also switch the text to light, so contrast always holds.
 * Put it on any element inside the container (default `main`): it looks for the `data-hour` sections there.
 */
export const colourJourney = defineEffect<{ container?: string }>({
  name: 'colour-journey',
  order: 10,
  init(el, { container = 'main' }) {
    const stops = qsa('[data-hour]', el.closest(container) ?? el);
    if (stops.length === 0) return;
    document.body.classList.add('journey');
    const read = () => {
      const line = innerHeight * 0.6;
      const hour = stops.filter((el) => el.getBoundingClientRect().top < line).at(-1)?.dataset.hour;
      if (hour) document.body.dataset.hour = hour;
      else delete document.body.dataset.hour;
    };
    ScrollTrigger.create({ start: 0, end: 'max', onUpdate: read, onRefresh: read });
  },
});
