// E13: marigold petals and champagne flecks tumble and pile up. Matter.js is fetched only when the
// section comes near, and the world sleeps while it is off screen.
import { phoneMQ, qs } from '@studio/motion';

const COLOURS = ['#e8a33d', '#f0b552', '#d98a1f', '#d4bc8a'];

export function initPetals(target: string | HTMLElement) {
  const host = typeof target === 'string' ? qs(target) : target;
  if (!host) return;
  const near = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      near.disconnect();
      void start(host);
    },
    { rootMargin: '10% 0px' },
  );
  near.observe(host);
}

async function start(host: HTMLElement) {
  const Matter = (await import('matter-js')).default;
  const { Engine, Bodies, Body, Composite } = Matter;
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1';
  host.appendChild(canvas);
  const ctx = canvas.getContext('2d')!;
  const dpr = Math.min(2, devicePixelRatio || 1);
  const W = host.clientWidth;
  const H = host.clientHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);

  const engine = Engine.create({ gravity: { x: 0, y: 0.35, scale: 0.001 } });
  const wall = { isStatic: true };
  Composite.add(engine.world, [
    Bodies.rectangle(W / 2, H + 40, W * 2, 80, wall),
    Bodies.rectangle(-40, H / 2, 80, H * 3, wall),
    Bodies.rectangle(W + 40, H / 2, 80, H * 3, wall),
  ]);
  const button = host.querySelector<HTMLElement>('a.pill');
  if (button) {
    const b = button.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    Composite.add(
      engine.world,
      Bodies.rectangle(b.left - h.left + b.width / 2, b.top - h.top + b.height / 2, b.width, b.height, {
        ...wall,
        chamfer: { radius: b.height / 2 - 1 },
      }),
    );
  }

  const count = phoneMQ.matches ? 45 : 110;
  const petals: { body: Matter.Body; r: number; colour: string }[] = [];
  const drop = () => {
    const r = 7 + Math.random() * 8;
    const body = Bodies.circle(Math.random() * W, -20 - Math.random() * 80, r * 0.7, {
      restitution: 0.2,
      friction: 0.6,
      frictionAir: 0.035 + Math.random() * 0.02,
    });
    Body.setVelocity(body, { x: (Math.random() - 0.5) * 2, y: 1 });
    Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.15);
    Composite.add(engine.world, body);
    petals.push({ body, r, colour: COLOURS[petals.length % COLOURS.length]! });
  };

  let visible = false;
  let frame = 0;
  let ticks = 0;
  const tick = () => {
    if (!visible) return;
    frame = requestAnimationFrame(tick);
    if (petals.length < count && ticks++ % 3 === 0) drop();
    Engine.update(engine, 1000 / 60);
    ctx.clearRect(0, 0, W, H);
    for (const { body, r, colour } of petals) {
      ctx.save();
      ctx.translate(body.position.x, body.position.y);
      ctx.rotate(body.angle);
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.ellipse(0, 0, r, r * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };
  new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting);
    cancelAnimationFrame(frame);
    if (visible) tick();
  }).observe(host);
}
