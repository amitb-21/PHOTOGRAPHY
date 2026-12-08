import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface Shot {
  src: string;
  srcset?: string;
  width: number;
  height: number;
  focalX?: number;
  focalY?: number;
  alt: string;
}

interface Entry {
  name: string;
  file: string;
  widths: number[];
  w: number;
  h: number;
}

const file = resolve(process.cwd(), 'public/test-photos/manifest.json');
const own: Entry[] = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Entry[]) : [];

/** Each picture by its part in the mockup: [text found in the file name, focal x, focal y, description]. */
const roles = {
  aisle: ['vidit', 0.5, 0.55, 'A flower mandap at the end of a white aisle, hills behind'],
  mandap: ['amish', 0.55, 0.55, 'A wedding ceremony under a pink flower mandap'],
  lights: ['d9RsO', 0.58, 0.36, 'A bride and groom standing close under golden lights'],
  road: ['ikshana', 0.5, 0.66, 'A couple in red on a road under green trees'],
  river: ['sean', 0.5, 0.56, 'A couple in red and ivory beside a river'],
  outfits: ['YaQpz', 0.55, 0.62, 'Wedding outfits hanging among bright bougainvillea'],
  hands: ['love-arya', 0.45, 0.45, 'Hands with mehendi and red bangles held together'],
  dance: ['sammy', 0.48, 0.66, 'Guests dancing under hanging flowers, black and white'],
  firstDance: ['fotografo', 0.5, 0.6, 'A couple dancing in falling confetti'],
  flowers: ['alexander', 0.5, 0.5, 'Close view of roses and wildflowers'],
  rings: ['beatriz', 0.5, 0.45, 'Two rings resting on pale pink flowers'],
  lake: ['eugenia', 0.38, 0.35, 'A couple beside a lake in autumn light'],
  gazebo: ['jeremy', 0.5, 0.45, 'Chairs facing a flowered gazebo'],
  confetti: ['leonardo', 0.42, 0.45, 'A couple kissing as friends throw petals'],
  bouquet: ['nathan', 0.6, 0.55, 'A bouquet held in low evening sun'],
  table: ['lanty', 0.5, 0.55, 'A long table laid for the reception'],
} as const;

export type Role = keyof typeof roles;

export function photo(role: Role): Shot {
  const [needle, focalX, focalY, alt] = roles[role];
  const entry = own.find((p) => p.file.includes(needle));
  if (!entry) {
    const n = (Object.keys(roles).indexOf(role) % 12) + 1;
    const wide = [1, 3, 6, 8, 11].includes(n);
    const src = `/art/p${String(n).padStart(2, '0')}.svg`;
    return { src, width: wide ? 1600 : 1067, height: wide ? 1067 : 1600, focalX, focalY, alt };
  }
  return {
    src: `/test-photos/${entry.name}-2000.webp`,
    srcset: `/test-photos/${entry.name}-900.webp ${entry.widths[0]}w, /test-photos/${entry.name}-2000.webp ${entry.widths[1]}w`,
    width: entry.w,
    height: entry.h,
    focalX,
    focalY,
    alt,
  };
}

export const all: Shot[] = (Object.keys(roles) as Role[]).map(photo);
