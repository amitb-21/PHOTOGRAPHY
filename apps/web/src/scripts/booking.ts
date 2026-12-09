import { gsap } from 'gsap';
import { qs, reducedMotion } from '@studio/motion';
import { formatDay, formatINR } from './format';
import { TOTAL_PAISE, ADVANCE_PAISE, ADVANCE_PERCENT, EVENT_DAYS } from '../data/booking-demo';
import { petals } from './petals';

/** Booking card: flips to the confirmation face and drops petals. Demo only, nothing is sent. */
export function initBooking() {
  const card = qs('[data-booking]');
  if (!card) return;
  const front = qs('.bk__front', card)!;
  const back = qs('.bk__back', card)!;
  const heading = qs('#bk-back-title', card)!;
  const confirm = qs<HTMLButtonElement>('[data-bk-confirm]', card)!;
  const reset = qs<HTMLButtonElement>('[data-bk-reset]', card)!;

  qs('[data-bk-days]', card)!.textContent = EVENT_DAYS.map(formatDay).join(' & ');
  qs('[data-bk-total]', card)!.textContent = formatINR(TOTAL_PAISE);
  qs('[data-bk-advance]', card)!.textContent = formatINR(ADVANCE_PAISE);
  qs('[data-bk-pct]', card)!.textContent = `${ADVANCE_PERCENT}%`;

  gsap.set([front, back], { transformPerspective: 1000 });

  function flip(from: HTMLElement, to: HTMLElement, after: () => void) {
    if (reducedMotion) {
      from.hidden = true;
      to.hidden = false;
      after();
      return;
    }
    gsap.to(from, {
      rotationY: -90,
      duration: 0.25,
      ease: 'power2.in',
      onComplete() {
        from.hidden = true;
        gsap.set(from, { rotationY: 0 });
        to.hidden = false;
        gsap.fromTo(
          to,
          { rotationY: 90 },
          {
            rotationY: 0,
            duration: 0.4,
            ease: 'power3.out',
            onComplete: () => {
              gsap.set(to, { clearProps: 'transform' });
              after();
            },
          },
        );
      },
    });
  }

  confirm.addEventListener('click', () => {
    flip(front, back, () => heading.focus({ preventScroll: true }));
    petals();
  });
  reset.addEventListener('click', () => flip(back, front, () => confirm.focus({ preventScroll: true })));
}
