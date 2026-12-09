// The studio's own effects: they use this site's markup, copy and colours, so they live in the app, not in
// @studio/motion. They register in the same registry (see index.ts) and bind with data-effect like the rest.
import { defineEffect, phoneMQ, qs, qsa } from '@studio/motion';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

/** E10: prints you can pick up and throw; on phones a pile that spreads on tap. */
async function prints(rail: HTMLElement) {
  const items = qsa(':scope > li', rail);
  const button = qs<HTMLButtonElement>('[data-prints-button]');
  const [{ Draggable }, { InertiaPlugin }, { Flip }] = await Promise.all([
    import('gsap/Draggable'),
    import('gsap/InertiaPlugin'),
    import('gsap/Flip'),
  ]);
  gsap.registerPlugin(Draggable, InertiaPlugin, Flip);

  const hint = qs('[data-prints-hint]');

  /** Phones: a pile that spreads on tap (dragging would fight the scroll). */
  const pile = () => {
    let piled = true;
    rail.classList.add('is-piled');
    const label = () => {
      if (button) button.textContent = piled ? 'Spread the prints' : 'Stack the prints';
    };
    const toggle = () => {
      const state = Flip.getState(items);
      piled = !piled;
      rail.classList.toggle('is-piled', piled);
      label();
      Flip.from(state, {
        duration: 0.8,
        ease: 'power3.out',
        stagger: 0.05,
        absolute: true,
        onComplete: () => {
          gsap.set(items, { clearProps: 'all' });
          ScrollTrigger.refresh();
        },
      });
    };
    const open = () => piled && toggle();
    label();
    button?.addEventListener('click', toggle);
    rail.addEventListener('click', open);
    return () => {
      button?.removeEventListener('click', toggle);
      rail.removeEventListener('click', open);
      rail.classList.remove('is-piled');
      gsap.set(items, { clearProps: 'all' });
    };
  };

  /** Wider screens: move the prints about freely; the button puts them back. */
  const loose = () => {
    let z = 5;
    rail.classList.add('is-loose');
    if (hint) hint.hidden = false;
    if (button) button.textContent = 'Put them back';
    const drags = Draggable.create(items, {
      type: 'x,y',
      bounds: rail.closest('section') as HTMLElement,
      inertia: true,
      edgeResistance: 0.65,
      onPress() {
        this.target.style.zIndex = String(++z);
        this.target.classList.add('is-lifted');
        gsap.to(this.target, { scale: 1.05, rotation: gsap.utils.random(-6, 6), duration: 0.2 });
      },
      onRelease() {
        gsap.to(this.target, { scale: 1, duration: 0.35, ease: 'power2.out' });
      },
    });
    const reset = () => {
      gsap.killTweensOf(items);
      gsap.to(items, {
        x: 0,
        y: 0,
        rotation: 0,
        scale: 1,
        duration: 0.6,
        ease: 'power3.out',
        stagger: 0.04,
        onComplete: () => {
          gsap.set(items, { clearProps: 'transform,zIndex' });
          items.forEach((li) => li.classList.remove('is-lifted'));
        },
      });
    };
    button?.addEventListener('click', reset);
    return () => {
      button?.removeEventListener('click', reset);
      drags.forEach((d) => d.kill());
      rail.classList.remove('is-loose');
      if (hint) hint.hidden = true;
      gsap.set(items, { clearProps: 'all' });
      items.forEach((li) => li.classList.remove('is-lifted'));
    };
  };

  // The window can change size or zoom after loading, so switch modes when it does.
  let undo: (() => void) | undefined;
  const apply = () => {
    undo?.();
    undo = phoneMQ.matches ? pile() : loose();
    ScrollTrigger.refresh();
  };
  if (button) button.hidden = false;
  apply();
  phoneMQ.addEventListener('change', apply);
}

/** E12: the three words light up one by one as you scroll. */
function words(text: HTMLElement) {
  const spans = qsa(':scope > span', text);
  if (!spans.length) return;
  gsap.set(spans, { color: 'rgba(236,231,221,0.45)' });
  const tl = gsap.timeline({
    scrollTrigger: { trigger: spans[0]!.parentElement, start: 'top 75%', end: 'bottom 45%', scrub: 0.6 },
  });
  spans.forEach((s, i) => {
    tl.to(s, { color: '#d4bc8a', x: 0, duration: 1 }, i);
    if (i < spans.length - 1) tl.to(s, { color: '#ece7dd', duration: 0.6 }, i + 1);
  });
}

/** E14: the words grow until one heavy stroke fills the screen with navy, then the invitation appears. */
function zoomThrough(section: HTMLElement) {
  const text = qs('[data-zoom-text]');
  const stem = qs('[data-zoom-stem]');
  const after = qs('[data-zoom-after]');
  if (!text || !stem || !after) return;
  section.classList.add('is-zoom');
  const source = qs<HTMLTemplateElement>('template[data-zoom-source]', section);
  if (source) qs('[data-zoom-flying]', section)?.append(source.content.cloneNode(true));
  const origin = () => {
    const t = text.getBoundingClientRect();
    const s = stem.getBoundingClientRect();
    const scale = (gsap.getProperty(text, 'scale') as number) || 1;
    return `${(s.left + s.width / 2 - t.left) / scale}px ${(s.top + s.height * 0.62 - t.top) / scale}px`;
  };
  gsap.set(text, { transformOrigin: origin() });
  gsap.set(after, { autoAlpha: 0, y: 40 });
  const photos = qsa('[data-zoom-photo]', section);
  gsap.set(photos, { xPercent: -50, yPercent: -50, autoAlpha: 0 });
  // where each photo passes, as a share of the screen from its middle
  const lanes = phoneMQ.matches
    ? [
        [-0.22, -0.24],
        [0.24, -0.1],
        [-0.2, 0.2],
        [0.22, 0.27],
        [0, -0.3],
      ]
    : [
        [-0.3, -0.14],
        [0.31, -0.18],
        [-0.24, 0.24],
        [0.27, 0.2],
        [0.02, -0.28],
      ];
  const tl = gsap.timeline({
    scrollTrigger: {
      trigger: section,
      start: 'top top',
      // phones: no pinning longer than about one and a half screens
      end: phoneMQ.matches ? '+=170%' : '+=430%', // same scroll per step as before the photos
      scrub: 0.8,
      pin: true,
      invalidateOnRefresh: true,
    },
  });
  // First the words: one slow, building dive into a heavy stroke until the screen is navy.
  tl.to(text, {
    scale: 90,
    x: () => innerWidth / 2 - (stem.getBoundingClientRect().left + stem.offsetWidth / 2),
    y: () => innerHeight / 2 - (stem.getBoundingClientRect().top + stem.offsetHeight * 0.62),
    duration: 3,
    ease: 'power3.in',
  })
    .to(section, { backgroundColor: '#1f2d4d', duration: 0.4 }, 2.6)
    .to(text, { autoAlpha: 0, duration: 0.3 }, 2.8);
  // Then, inside the navy, the photos come out of the distance one after another and sweep past.
  const first = 3;
  photos.forEach((photo, i) => {
    const [lx, ly] = lanes[i % lanes.length]!;
    const at = first + i * 0.7;
    tl.fromTo(
      photo,
      { x: () => innerWidth * lx! * 0.25, y: () => innerHeight * ly! * 0.25, scale: 0.12, autoAlpha: 0 },
      {
        x: () => innerWidth * lx!,
        y: () => innerHeight * ly!,
        scale: 1,
        autoAlpha: 1,
        duration: 1,
        ease: 'power1.out',
        immediateRender: false,
      },
      at,
    ).to(
      photo,
      {
        x: () => innerWidth * lx! * 3.2,
        y: () => innerHeight * ly! * 3.2,
        scale: 2.8,
        autoAlpha: 0,
        duration: 0.8,
        ease: 'power2.in',
      },
      at + 1,
    );
  });
  tl.to(after, { autoAlpha: 1, y: 0, duration: 0.7, ease: 'power2.out' }, first + photos.length * 0.7 + 0.8);
}

/**
 * All the photos pour in from above, circle together, then sweep away to the left, tied to the scroll.
 * Wide screens hold the page while it plays; phones let it pass, to keep to one pin there.
 */
function swirl(section: HTMLElement) {
  const holder = qs('[data-swirl-cards]', section);
  if (holder) {
    qsa<HTMLImageElement>('[data-swirl-source] .grid__item img')
      .slice(0, 14)
      .forEach((img) => {
        const card = document.createElement('figure');
        card.className = 'whirl';
        card.dataset.swirlPhoto = '';
        card.style.setProperty('--ar', (img.width / img.height || 1.5).toFixed(4));
        const copy = img.cloneNode() as HTMLImageElement;
        copy.removeAttribute('style');
        copy.alt = '';
        copy.sizes = '(min-width: 900px) 14vw, 30vw';
        card.append(copy);
        holder.append(card);
      });
  }
  const cards = qsa('[data-swirl-photo]', section);
  section.classList.add('is-on');
  gsap.set(cards, { xPercent: -50, yPercent: -50 });
  const clamp = gsap.utils.clamp(0, 1);
  const out = (t: number) => 1 - (1 - t) ** 3;
  const state = { p: 0 };
  const render = () => {
    const w = section.clientWidth;
    const h = section.clientHeight;
    const rx = w * (phoneMQ.matches ? 0.36 : 0.34);
    const ry = h * 0.34;
    cards.forEach((card, i) => {
      const share = i / cards.length;
      const fall = out(clamp((state.p - share * 0.16) / 0.22)); // arrive one after another
      const leave = clamp((state.p - 0.68 - share * 0.14) / 0.18) ** 2; // and leave the same way
      const angle = share * Math.PI * 2 + state.p * Math.PI * 2.4;
      const depth = Math.sin(angle); // front of the ring is bigger and on top
      const x = Math.cos(angle) * rx - leave * (w * 0.6 + rx * 2);
      const y = depth * ry - (1 - fall) * (h * 0.9 + ry);
      gsap.set(card, {
        x,
        y,
        rotation: Math.cos(angle) * 10 + (1 - fall) * 220 - leave * 90,
        scale: 0.9 + depth * 0.18,
        zIndex: Math.round((depth + 1) * 10),
        autoAlpha: fall > 0.01 && leave < 0.99 ? 1 : 0,
      });
    });
  };
  gsap.to(state, {
    p: 1,
    ease: 'none',
    onUpdate: render,
    scrollTrigger: phoneMQ.matches
      ? { trigger: section, start: 'top 85%', end: 'bottom 15%', scrub: 1, onRefresh: render }
      : { trigger: section, start: 'top top', end: '+=240%', scrub: 1, pin: true, onRefresh: render },
  });
  render();
}

/**
 * One pinned stage where each phase of the wedding is a whole screen, like a page of its own: it arrives
 * from a different side (mixed up on every visit), draws closer while it holds, then leaves to the left.
 */
function phaseStage(section: HTMLElement) {
  const items = qsa('[data-phase]', section);
  section.classList.add('is-stage');
  gsap.set(items.slice(1), { autoAlpha: 0 });

  const sides: gsap.TweenVars[] = gsap.utils.shuffle([
    { yPercent: -100 }, // from above
    { yPercent: 100 }, // from below
    { xPercent: -100 }, // from the left
    { xPercent: 100 }, // from the right
  ]);
  const from = (i: number) => ({ ...sides[i % sides.length]!, autoAlpha: 1 });
  const home = { xPercent: 0, yPercent: 0, scale: 1, rotation: 0, autoAlpha: 1 };

  const tl = gsap.timeline({
    scrollTrigger: {
      trigger: section,
      start: 'top top',
      end: phoneMQ.matches ? '+=150%' : '+=380%',
      scrub: 0.8,
      pin: true,
    },
  });
  const STEP = 1.9;
  items.forEach((item, i) => {
    const last = i === items.length - 1;
    const enter = Math.max(0, i * STEP - 0.6);
    const leave = i * STEP + 1.3; // as the next page is sliding over
    if (i > 0) {
      tl.fromTo(
        item,
        from(i),
        { ...home, duration: 0.9, ease: 'power2.inOut', immediateRender: false },
        enter,
      );
    }
    // the photo draws closer for as long as its page is on screen
    tl.fromTo(
      item.querySelector('img'),
      { scale: 1 },
      { scale: 1.14, duration: leave + 0.7 - enter, ease: 'none', immediateRender: false },
      enter,
    );
    if (!last) {
      tl.to(item, { xPercent: -100, scale: 0.88, rotation: -5, duration: 0.8, ease: 'power2.inOut' }, leave);
    }
  });
}

/** Contact: the envelope opens, the invitation rises out of it, petals fall. Parts: `[data-flap]`, `[data-invite]`, `[data-pocket]`. */
function envelope(host: HTMLElement) {
  const card = qs('[data-invite]', host);
  if (!card) return;
  host.classList.add('is-sealed');
  gsap
    .timeline({ delay: 0.35, onComplete: () => host.classList.remove('is-sealed') })
    .to(qs('[data-flap]', host), { rotationX: 180, duration: 0.8, ease: 'power3.inOut' })
    .from(card, { y: 260, scale: 0.86, duration: 1.2, ease: 'expo.out' }, '-=0.15')
    .to(qs('[data-pocket]', host), { yPercent: 130, autoAlpha: 0, duration: 0.8, ease: 'power2.in' }, '-=1');
  void import('./petals').then(({ initPetals }) => initPetals(host));
}

export const appEffects = [
  defineEffect({
    name: 'carousel',
    order: 40,
    init(el) {
      void import('../scripts/carousel').then(({ initCarousel }) => initCarousel(el));
    },
  }),
  defineEffect({ name: 'words', order: 80, init: words }),
  defineEffect({ name: 'zoom-through', order: 90, init: zoomThrough }),
  defineEffect({
    name: 'prints',
    order: 100,
    init(el) {
      void prints(el);
    },
  }),
  defineEffect({ name: 'swirl', order: 110, init: swirl }),
  defineEffect({ name: 'phase-stage', order: 120, init: phaseStage }),
  defineEffect({ name: 'envelope', order: 153, init: envelope }),
  defineEffect({
    name: 'petals',
    order: 200,
    init(el) {
      void import('./petals').then(({ initPetals }) => initPetals(el));
    },
  }),
];
