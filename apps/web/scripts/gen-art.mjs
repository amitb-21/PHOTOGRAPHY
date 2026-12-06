// Generates placeholder "photographs" (SVG) into public/art. Run: pnpm --filter web art
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'art');
mkdirSync(out, { recursive: true });

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// [sky top, sky mid, sky bottom, sun, hill far, hill mid, hill near]
const palettes = [
  ['#2b1d3f', '#b4476b', '#f4a261', '#ffe3a8', '#6b2c5a', '#3d1c4a', '#1a0f2a'],
  ['#0f2740', '#2f5d8a', '#f0b27a', '#fff1c9', '#35567a', '#1e3a57', '#0d1b2c'],
  ['#3a1f2b', '#c0563f', '#f6c177', '#fff0c2', '#7a3b3b', '#4a2429', '#22110f'],
  ['#12313a', '#3f7d7a', '#e9c77b', '#fff6d6', '#2f5f61', '#1c3f44', '#0b1f22'],
  ['#2a1b36', '#8e4a7a', '#f2b5a0', '#ffe9d6', '#5b3a6b', '#35224a', '#150e22'],
  ['#1b2845', '#51608f', '#e8b4a0', '#fdebd0', '#3b4a73', '#25304f', '#0f1528'],
  ['#40201a', '#b3552e', '#f2c078', '#fff2cc', '#7c3a22', '#4b2316', '#1f0f0a'],
  ['#1e2a2e', '#5b7f7a', '#d9c7a0', '#fbf2d9', '#3e5a58', '#2a403f', '#121f20'],
];

const photos = [
  { id: 'p01', w: 1600, h: 1067, pal: 0, couple: true },
  { id: 'p02', w: 1067, h: 1600, pal: 2, couple: true },
  { id: 'p03', w: 1600, h: 1067, pal: 1, couple: false },
  { id: 'p04', w: 1200, h: 1200, pal: 4, couple: true },
  { id: 'p05', w: 1067, h: 1600, pal: 3, couple: false },
  { id: 'p06', w: 1600, h: 1067, pal: 6, couple: true },
  { id: 'p07', w: 1067, h: 1600, pal: 5, couple: true },
  { id: 'p08', w: 1600, h: 1067, pal: 7, couple: false },
  { id: 'p09', w: 1200, h: 1200, pal: 2, couple: true },
  { id: 'p10', w: 1067, h: 1600, pal: 0, couple: false },
  { id: 'p11', w: 1600, h: 1067, pal: 4, couple: true },
  { id: 'p12', w: 1067, h: 1600, pal: 1, couple: true },
];

function hill(r, w, h, base, amp, color) {
  const pts = [];
  const n = 6;
  const phase = r() * 6;
  for (let i = 0; i <= n; i++) {
    const x = (w / n) * i;
    const y = h * base - Math.sin(i * 1.1 + phase) * amp * h - r() * amp * h * 0.5;
    pts.push([x, y]);
  }
  let d = `M0 ${h} L${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [px, py] = pts[i - 1];
    const [x, y] = pts[i];
    const cx = (px + x) / 2;
    d += ` C${cx} ${py} ${cx} ${y} ${x} ${y}`;
  }
  d += ` L${w} ${h} Z`;
  return `<path d="${d}" fill="${color}"/>`;
}

function couple(cx, gy, s, color) {
  // two simple standing silhouettes, close together
  const f = (x, hgt, wid) => `
    <circle cx="${x}" cy="${gy - hgt - s * 0.09}" r="${s * 0.055}" fill="${color}"/>
    <path d="M${x - wid} ${gy} Q${x - wid * 0.9} ${gy - hgt * 0.55} ${x - s * 0.03} ${gy - hgt}
             L${x + s * 0.03} ${gy - hgt} Q${x + wid * 0.9} ${gy - hgt * 0.55} ${x + wid} ${gy} Z" fill="${color}"/>`;
  return f(cx - s * 0.06, s * 0.42, s * 0.11) + f(cx + s * 0.07, s * 0.46, s * 0.07);
}

for (const [i, p] of photos.entries()) {
  const r = rng(1000 + i * 77);
  const c = palettes[p.pal];
  const { w, h } = p;
  const sunX = w * (0.25 + r() * 0.5);
  const sunY = h * (0.38 + r() * 0.12);
  const sunR = Math.min(w, h) * (0.07 + r() * 0.04);
  let bokeh = '';
  for (let k = 0; k < 16; k++) {
    const bx = r() * w,
      by = r() * h * 0.75,
      br = Math.min(w, h) * (0.015 + r() * 0.05);
    bokeh += `<circle cx="${bx.toFixed(0)}" cy="${by.toFixed(0)}" r="${br.toFixed(0)}" fill="#fff" opacity="${(0.04 + r() * 0.1).toFixed(2)}"/>`;
  }
  const groundY = h * 0.84;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset=".55" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[2]}"/></linearGradient>
<radialGradient id="glow" cx="${sunX}" cy="${sunY}" r="${sunR * 7}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${c[3]}" stop-opacity=".85"/><stop offset="1" stop-color="${c[3]}" stop-opacity="0"/></radialGradient>
<radialGradient id="vig" cx=".5" cy=".5" r=".75"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></radialGradient>
</defs>
<rect width="${w}" height="${h}" fill="url(#sky)"/>
<rect width="${w}" height="${h}" fill="url(#glow)"/>
<circle cx="${sunX}" cy="${sunY}" r="${sunR}" fill="${c[3]}"/>
${bokeh}
${hill(r, w, h, 0.66, 0.05, c[4])}
${hill(r, w, h, 0.76, 0.045, c[5])}
${hill(r, w, h, 0.86, 0.03, c[6])}
${p.couple ? couple(w * (0.35 + r() * 0.3), groundY + h * 0.02, Math.min(w, h) * 0.8, c[6]) : ''}
<rect width="${w}" height="${h}" fill="url(#vig)"/>
<text x="${w - 28}" y="${h - 26}" text-anchor="end" font-family="sans-serif" font-size="${Math.round(Math.min(w, h) * 0.022)}" letter-spacing="3" fill="#fff" opacity=".45">PLACEHOLDER ${String(i + 1).padStart(2, '0')}</text>
</svg>`;
  writeFileSync(join(out, `${p.id}.svg`), svg.replace(/\n\s*/g, ''));
}
console.log(`wrote ${photos.length} placeholder images to ${out}`);
