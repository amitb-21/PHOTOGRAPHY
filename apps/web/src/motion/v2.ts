// Design V2 effects (docs/DESIGN.md §5). Every initial "hidden" state is set here in JS, so with no
// JavaScript or with reduced motion the page is simply still and complete.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { qs, qsa, phoneMQ, reducedMotion } from './lib';
import { setScrollWeight } from './scroll';

gsap.registerPlugin(ScrollTrigger, SplitText);

// small screens get a lighter focus pull: a heavy blur costs them noticeably more
const SOFT = phoneMQ.matches ? 'blur(4px) brightness(1.15)' : 'blur(22px) brightness(1.3)';
const SHARP = 'blur(0px) brightness(1)';

/** E3: a photo arrives huge, soft and tilted, then settles and focuses. */
export function flyIn(selector: string, tilt = -4) {
  // never hidden: this is usually the biggest picture on the screen, so it paints at once
  const el = qs(selector);
  if (!el || reducedMotion) return () => {};
  gsap.set(el, { scale: 1.5, rotation: tilt, filter: SOFT, transformOrigin: '50% 55%' });
  return () => {
    // wait for the picture itself, or the focus pull is spent on an empty box (but never for long)
    const img = el.querySelector('img');
    void Promise.race([img?.decode().catch(() => {}), new Promise((r) => setTimeout(r, 1500))]).then(() =>
      gsap.to(el, {
        scale: 1,
        rotation: 0,
        filter: SHARP,
        duration: 2.4,
        ease: 'power3.out',
        onComplete: () => void gsap.set(el, { clearProps: 'filter,transform' }),
      }),
    );
  };
}

/** Headline lines rise one after another. */
export function riseLines(selector: string) {
  const el = qs(selector);
  if (!el || reducedMotion) return async () => {};
  gsap.set(el, { autoAlpha: 0 });
  return async () => {
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1200))]);
    // SplitText counts a line break even when CSS hides it, which showed extra lines mid-animation
    const original = el.innerHTML;
    el.querySelectorAll('br').forEach((br) => {
      if (getComputedStyle(br).display === 'none') br.replaceWith(' ');
    });
    const split = SplitText.create(el, { type: 'lines' });
    gsap.set(el, { autoAlpha: 1 });
    gsap.from(split.lines, {
      yPercent: 60,
      autoAlpha: 0,
      duration: 1.1,
      stagger: 0.14,
      ease: 'expo.out',
      onComplete: () => {
        split.revert();
        el.innerHTML = original;
      },
    });
  };
}

/**
 * E2: the giant headline shrinks as the page moves on. On wide screens the opening holds while it does,
 * and the photograph behind pushes in; on phones it simply shrinks on its way out.
 */
function heroShrink() {
  const h = qs('[data-shrink]');
  const hero = h?.closest('section');
  if (!h || !hero) return;
  const from = { scale: 1, transformOrigin: '0% 100%' };
  if (phoneMQ.matches || hero.classList.contains('bare')) {
    gsap.fromTo(h, from, {
      scale: 0.6,
      ease: 'none',
      immediateRender: false,
      scrollTrigger: { start: 0, end: 420, scrub: 0.6 },
    });
    return;
  }
  const faded = qsa(':scope > .kicker, :scope > .aside', hero);
  gsap
    .timeline({
      defaults: { ease: 'none' },
      scrollTrigger: { trigger: hero, start: 'top top', end: '+=80%', pin: true, scrub: 0.6 },
    })
    .fromTo(h, from, { scale: 0.42 }, 0)
    .fromTo(faded, { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.4, immediateRender: false }, 0)
    .fromTo(qs('[data-fly] img', hero), { scale: 1 }, { scale: 1.16 }, 0);
}

/** E4: endless sideways band. It follows the way you scroll, and stops under the pointer. */
function marquee() {
  const track = qs('[data-marquee]');
  if (!track) return;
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
}

/**
 * E5: headings arrive tilted and straighten as you scroll; the turn ends well up the screen so it is
 * plainly seen. Only headings: tilting a whole colour band slid it over the section above.
 */
function tilted() {
  const turn = (selector: string, angle: number, end: string) =>
    qsa(selector).forEach((el, i) => {
      const flip = i % 2 ? -1 : 1;
      gsap.fromTo(
        el,
        { rotation: angle * flip, y: 60 },
        {
          rotation: 0,
          y: 0,
          ease: 'none',
          transformOrigin: flip > 0 ? '0% 0%' : '100% 0%',
          scrollTrigger: { trigger: el, start: 'top 95%', end, scrub: 0.5 },
        },
      );
    });
  turn('[data-tilt]', phoneMQ.matches ? 7 : 9, 'top 30%');
}

/** E7: the film opens from a rounded card to the whole screen, then rests there a moment. */
function filmGrow() {
  const section = qs('[data-film]');
  const screen = qs('[data-film-screen]');
  if (!section || !screen) return;
  section.classList.add('is-grow');
  const phone = phoneMQ.matches;
  const tl = gsap.timeline({
    scrollTrigger: phone
      ? { trigger: section, start: 'top 80%', end: 'top 10%', scrub: 0.6 }
      : { trigger: section, start: 'top top', end: '+=160%', scrub: 0.8, pin: true },
  });
  tl.fromTo(
    screen,
    { clipPath: phone ? 'inset(10% 7% 10% 7% round 20px)' : 'inset(18% 22% 18% 22% round 20px)' },
    { clipPath: 'inset(0% 0% 0% 0% round 0px)', ease: 'none', duration: 1 },
  );
  const hint = qs('[data-film-hint]', screen);
  // the last stretch of the pin holds the full screen
  if (!phone && hint) {
    tl.fromTo(hint, { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: 0.2 }, 0.95).to(
      {},
      { duration: 0.3 },
    );
  }
}

/**
 * E8: each row is tied to the scroll: scrolling down draws the hairline and brings in number, name,
 * words and photo; scrolling back up takes them away again. The window is shorter than a row, so they
 * go one at a time.
 */
function lineDraw() {
  qsa('[data-draw] > li').forEach((li) => {
    const parts = Array.from(li.children);
    gsap.set(li, { '--draw': 0 });
    gsap.set(parts, { autoAlpha: 0, y: 36 });
    gsap
      .timeline({ scrollTrigger: { trigger: li, start: 'top 92%', end: 'top 52%', scrub: 1.4 } })
      .to(li, { '--draw': 1, duration: 0.8, ease: 'power2.out' })
      .to(parts, { autoAlpha: 1, y: 0, duration: 0.6, stagger: 0.14, ease: 'power2.out' }, 0.15);
  });
}

/** E9: arches fill from the bottom up. */
function arches() {
  qsa('[data-arch]').forEach((fig) => {
    const img = fig.querySelector('img');
    if (!img) return;
    gsap.fromTo(
      img,
      { clipPath: 'inset(100% 0% 0% 0%)', scale: 1.3 },
      {
        clipPath: 'inset(0% 0% 0% 0%)',
        scale: 1,
        ease: 'none',
        scrollTrigger: { trigger: fig, start: 'top 90%', end: 'top 30%', scrub: 0.8 },
      },
    );
  });
}

/** E10: prints you can pick up and throw; on phones a pile that spreads on tap. */
async function prints() {
  const rail = qs('[data-prints]');
  if (!rail) return;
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
function words() {
  const spans = qsa('[data-words] > span');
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
function zoomThrough() {
  const section = qs('[data-zoom]');
  const text = qs('[data-zoom-text]');
  const stem = qs('[data-zoom-stem]');
  const after = qs('[data-zoom-after]');
  if (!section || !text || !stem || !after) return;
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
 * E15: the day passes as you read. Sections name their hour (data-hour); the page takes the hour of the
 * last one to reach mid-screen. Dusk and night also switch the text to light, so contrast always holds.
 */
function colourJourney() {
  const stops = qsa('main [data-hour]');
  if (stops.length === 0) return;
  document.body.classList.add('journey');
  const read = () => {
    const line = innerHeight * 0.6;
    const hour = stops.filter((el) => el.getBoundingClientRect().top < line).at(-1)?.dataset.hour;
    if (hour) document.body.dataset.hour = hour;
    else delete document.body.dataset.hour;
  };
  ScrollTrigger.create({ start: 0, end: 'max', onUpdate: read, onRefresh: read });
}

const refreshSoon = () => {
  const refresh = () => {
    ScrollTrigger.sort();
    ScrollTrigger.refresh();
  };
  window.addEventListener('load', refresh);
  setTimeout(refresh, 800);
};

/** Smooth scrolling is started by the page (motion/site.ts on the real site). */
export async function homeEffects() {
  if (reducedMotion) return;
  const [{ runIntro }, { initCarousel }, { initPetals }] = await Promise.all([
    import('../scripts/intro'),
    import('../scripts/carousel'),
    import('./petals'),
  ]);
  const photo = flyIn('[data-fly]', -3);
  const headline = riseLines('[data-shrink]');
  void runIntro().then(() => {
    photo();
    // the picture gets a moment to itself before the words arrive
    setTimeout(() => void headline(), 500);
  });
  heroShrink(); // first, so the sections below are measured after its pin
  colourJourney(); // before the ending, which reads its colours from the hour
  marquee();
  tilted();
  initCarousel();
  filmGrow();
  lineDraw();
  arches();
  words();
  zoomThrough();
  await prints();
  initPetals('[data-petals]');
  refreshSoon();
}

/**
 * All the photos pour in from above, circle together, then sweep away to the left, tied to the scroll.
 * Wide screens hold the page while it plays; phones let it pass, to keep to one pin there.
 */
function swirl() {
  const section = qs('[data-swirl]');
  if (!section) return;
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
function phaseStage() {
  const section = qs('[data-phases]');
  if (!section) return;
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

/** A touch more weight (5%) where there is something to take in. */
function slowDown() {
  qsa('[data-slow]').forEach((el) =>
    ScrollTrigger.create({
      trigger: el,
      start: 'top 40%',
      end: () =>
        `+=${el.parentElement?.classList.contains('pin-spacer') ? el.parentElement.offsetHeight : el.offsetHeight}`,
      onToggle: (self) => setScrollWeight(self.isActive ? 0.95 : 1),
    }),
  );
}

export async function storyEffects() {
  if (reducedMotion) return;
  const { initDarkroom } = await import('./darkroom');
  const cover = flyIn('[data-fly]', 3);
  const title = riseLines('[data-title]');
  cover();
  void title();
  initDarkroom({ selector: '.grid__item, [data-develop]', parallax: false });
  tilted();
  swirl();
  phaseStage();
  slowDown();
  filmCards();
  refreshSoon();
}

/** E7 on the films page: each film opens from a rounded card as it comes up the screen. */
function filmCards() {
  qsa('[data-grow]').forEach((el) =>
    gsap.fromTo(
      el,
      { clipPath: 'inset(8% 8% 8% 8% round 20px)' },
      {
        clipPath: 'inset(0% 0% 0% 0% round 0px)',
        ease: 'none',
        scrollTrigger: { trigger: el, start: 'top 95%', end: 'top 35%', scrub: 0.6 },
      },
    ),
  );
}

/** Portfolio, films, about and contact: whichever of the effects the page has markup for. */
export async function pageEffects() {
  if (reducedMotion) return;
  tilted();
  filmCards();
  lineDraw(); // E8 on the packages list
  zoomThrough();
  if (qs('[data-develop]')) {
    const { initDarkroom } = await import('./darkroom');
    initDarkroom({ selector: '[data-develop]', parallax: false });
  }
  refreshSoon();
}
