import { gsap } from 'gsap';
import { phoneMQ } from '../lib';
import { defineEffect } from '../registry';

/** E3: a photo arrives huge, soft and tilted, then settles and focuses. Options: `tilt` (degrees, default -4). */
export const flyIn = defineEffect<{ tilt?: number }>({
  name: 'fly-in',
  order: 0,
  init(el, { tilt = -4 }) {
    // small screens get a lighter focus pull: a heavy blur costs them noticeably more
    const soft = phoneMQ.matches ? 'blur(4px) brightness(1.15)' : 'blur(22px) brightness(1.3)';
    // never hidden: this is usually the biggest picture on the screen, so it paints at once
    gsap.set(el, { scale: 1.5, rotation: tilt, filter: soft, transformOrigin: '50% 55%' });
    return {
      play() {
        // wait for the picture itself, or the focus pull is spent on an empty box (but never for long)
        const img = el.querySelector('img');
        return Promise.race([img?.decode().catch(() => {}), new Promise((r) => setTimeout(r, 1500))]).then(
          () => {
            gsap.to(el, {
              scale: 1,
              rotation: 0,
              filter: 'blur(0px) brightness(1)',
              duration: 2.4,
              ease: 'power3.out',
              onComplete: () => void gsap.set(el, { clearProps: 'filter,transform' }),
            });
          },
        );
      },
    };
  },
});
