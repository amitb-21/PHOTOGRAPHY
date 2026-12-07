import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface Shot {
  src: string;
  srcset?: string;
  w: number;
  h: number;
}

const file = resolve(process.cwd(), 'public/test-photos/manifest.json');
const own: Shot[] = existsSync(file)
  ? (JSON.parse(readFileSync(file, 'utf8')) as { name: string; w: number; h: number }[]).map((p) => ({
      src: `/test-photos/${p.name}-2000.webp`,
      srcset: `/test-photos/${p.name}-900.webp 900w, /test-photos/${p.name}-2000.webp 2000w`,
      w: p.w,
      h: p.h,
    }))
  : [];
const art: Shot[] = Array.from({ length: 12 }, (_, i) => {
  const wide = [1, 3, 6, 8, 11].includes(i + 1);
  return { src: `/art/p${String(i + 1).padStart(2, '0')}.svg`, w: wide ? 1600 : 1067, h: wide ? 1067 : 1600 };
});
const all = own.length ? own : art;

/** A picker per page: tall() and wide() walk through the pictures of that shape, repeating when they run out. */
export function picker(start = 0) {
  const tallPool = all.filter((p) => p.h >= p.w);
  const widePool = all.filter((p) => p.w > p.h);
  let t = start;
  let l = start;
  return {
    tall: () => (tallPool.length ? tallPool : all)[t++ % (tallPool.length || all.length)]!,
    wide: () => (widePool.length ? widePool : all)[l++ % (widePool.length || all.length)]!,
  };
}

export const days = ['Haldi', 'Mehendi', 'Sangeet', 'Pheras', 'Reception'];
