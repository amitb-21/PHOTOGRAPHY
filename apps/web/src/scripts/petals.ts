import { gsap } from 'gsap';
import { phoneMQ, reducedMotion } from '@studio/motion';

interface Particle {
  x: number;
  y: number;
  vy: number;
  sway: number;
  swayRate: number;
  phase: number;
  rot: number;
  spin: number;
  flip: number;
  flipRate: number;
  size: number;
  color: string;
  kind: 'petal' | 'fleck';
  delay: number;
}

const PETAL_COLORS = ['#f59e0b', '#f97316', '#fbbf24', '#ea8a0c', '#fb923c'];
const FLECK_COLORS = ['#d4bc8a', '#e8d7ae', '#f3e9d0'];

/** Marigold petals + champagne flecks on a canvas. Fewer particles on phones; nothing under reduced motion. */
export function petals() {
  if (reducedMotion) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:800;pointer-events:none';
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas.remove();
  ctx.scale(dpr, dpr);

  const count = phoneMQ.matches ? 38 : 90;
  const parts: Particle[] = Array.from({ length: count }, (_, i) => {
    const fleck = i % 4 === 0;
    return {
      x: gsap.utils.random(0, innerWidth),
      y: gsap.utils.random(-60, -10),
      vy: gsap.utils.random(70, 150),
      sway: gsap.utils.random(14, 46),
      swayRate: gsap.utils.random(0.8, 1.8),
      phase: gsap.utils.random(0, Math.PI * 2),
      rot: gsap.utils.random(0, Math.PI * 2),
      spin: gsap.utils.random(-2.2, 2.2),
      flip: gsap.utils.random(0, Math.PI * 2),
      flipRate: gsap.utils.random(2, 5),
      size: fleck ? gsap.utils.random(2, 4) : gsap.utils.random(9, 17),
      color: fleck ? gsap.utils.random(FLECK_COLORS) : gsap.utils.random(PETAL_COLORS),
      kind: fleck ? 'fleck' : 'petal',
      delay: gsap.utils.random(0, 1.4),
    };
  });

  let t = 0;
  const startedAt = performance.now();
  const tick = (_time: number, dtMs: number) => {
    const dt = Math.min(dtMs, 50) / 1000;
    t += dt;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    let alive = 0;
    for (const p of parts) {
      if (t < p.delay) {
        alive++;
        continue;
      }
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
      p.flip += p.flipRate * dt;
      const x = p.x + Math.sin(p.phase + t * p.swayRate) * p.sway;
      if (p.y > innerHeight + 30) continue;
      alive++;
      ctx.save();
      ctx.translate(x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.kind === 'fleck') {
        ctx.globalAlpha = 0.85;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * (0.5 + Math.abs(Math.cos(p.flip)) * 0.5));
      } else {
        ctx.scale(1, Math.max(0.15, Math.abs(Math.cos(p.flip))));
        ctx.beginPath();
        ctx.moveTo(0, -p.size);
        ctx.bezierCurveTo(p.size * 0.9, -p.size * 0.5, p.size * 0.7, p.size * 0.8, 0, p.size);
        ctx.bezierCurveTo(-p.size * 0.7, p.size * 0.8, -p.size * 0.9, -p.size * 0.5, 0, -p.size);
        ctx.fill();
      }
      ctx.restore();
    }
    if (!alive || performance.now() - startedAt > 8000) {
      gsap.ticker.remove(tick);
      canvas.remove();
    }
  };
  gsap.ticker.add(tick);
}
