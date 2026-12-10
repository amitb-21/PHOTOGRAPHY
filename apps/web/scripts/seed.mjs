#!/usr/bin/env node
// Fills a LOCAL stack with placeholder content, through the real admin API (same upload flow as the browser).
//   node scripts/seed.mjs http://127.0.0.1:8787     (needs SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD)
// Used by with-api.mjs when STACK_SEED is set. Placeholder artwork from public/art; no real people.
// SEED_PHOTOS=<folder> uses the .jpg/.png/.webp files in it instead, for judging the look on a local stack.
// Keep that folder outside the repo: those pictures are never committed.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const base = process.argv[2];
const email = process.env.SEED_ADMIN_EMAIL;
const password = process.env.SEED_ADMIN_PASSWORD;
if (!base || !email || !password) {
  console.error('Usage: SEED_ADMIN_EMAIL=.. SEED_ADMIN_PASSWORD=.. seed.mjs <apiUrl>');
  process.exit(2);
}
const art = resolve(dirname(fileURLToPath(import.meta.url)), '../public/art');
let cookie = '';

const folder = process.env.SEED_PHOTOS;
const own =
  folder && existsSync(folder)
    ? readdirSync(folder)
        .filter((f) => /.(jpe?g|png|webp)$/i.test(f))
        .sort()
        .map((f) => resolve(folder, f))
    : [];
if (folder && !own.length) throw new Error(`SEED_PHOTOS: no .jpg, .png or .webp files in ${folder}`);

async function call(method, path, { json, body, type } = {}) {
  const headers = { Origin: base };
  if (cookie) headers.Cookie = cookie;
  if (json !== undefined) headers['Content-Type'] = 'application/json';
  if (type) headers['Content-Type'] = type;
  const res = await fetch(`${base}/api/admin${path}`, {
    method,
    headers,
    body: json !== undefined ? JSON.stringify(json) : body,
  });
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${await res.text()}`);
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return res.json();
}

const rendered = new Map();
/** The web sizes of one picture, as WebP (as UPLOAD_SIZES). */
async function sizes(n) {
  if (rendered.has(n)) return rendered.get(n);
  const source = own.length
    ? readFileSync(own[(n - 1) % own.length])
    : readFileSync(resolve(art, `p${String(n).padStart(2, '0')}.svg`));
  const out = [];
  let dim;
  for (const w of [640, 960, 1280, 2048]) {
    const { data, info } = await sharp(source, own.length ? {} : { density: 144 })
      .rotate() // honour the camera's orientation tag
      .resize({ width: w, height: w, fit: 'inside' })
      .webp({ quality: 72 })
      .toBuffer({ resolveWithObject: true });
    out.push({ w, data });
    dim = { width: info.width, height: info.height };
  }
  const result = { out, ...dim };
  rendered.set(n, result);
  return result;
}

async function addPhoto(storyId, n, alt = '') {
  const img = await sizes(n);
  const slot = await call('POST', '/photos/pending', { json: storyId ? { storyId } : {} });
  for (const { w, data } of img.out)
    await call('PUT', `/uploads/${slot.base}/${w}`, { body: data, type: 'image/webp' });
  await call('POST', `/photos/${slot.base}/complete`, {
    json: { width: img.width, height: img.height, alt },
  });
  return slot.base;
}

await call('POST', '/auth/login', { json: { email, password } });

const category = {};
for (const name of ['Weddings', 'Pre-wedding', 'Haldi and mehendi', 'Sangeet', 'Maternity']) {
  category[name] = (await call('POST', '/categories', { json: { name } })).id;
}

const stories = [
  ['Weddings', 'Anaya and Rohan', 'Udaipur', '2027-02-14', true, [1, 2, 3, 4, 6, 8]],
  ['Weddings', 'Meera and Kabir', 'Jaipur', '2026-11-20', true, [2, 9, 10, 11]],
  ['Pre-wedding', 'Isha and Dev', 'Goa', '2026-10-03', true, [4, 5, 12, 7]],
  ['Haldi and mehendi', 'Tara and Arjun', 'Kochi', '2026-09-12', true, [6, 3, 5]],
  ['Sangeet', 'Naina and Vikram', 'Jodhpur', '2026-08-30', false, [7, 10, 1]],
];
let first;
for (const [cat, title, venue, eventDate, featured, photos] of stories) {
  const story = await call('POST', '/stories', {
    json: {
      categoryId: category[cat],
      title,
      venue,
      eventDate,
      description: 'Placeholder story. The studio will write a few lines about the day here.',
      featured,
    },
  });
  for (const n of photos) await addPhoto(story.id, n);
  await call('PATCH', `/stories/${story.id}`, { json: { published: true } });
  first ??= story;
}
// With your own pictures, the first wedding gets ceremonies, focus points and a cover, so the story page
// can be judged as it will look. Each picture is found by a piece of its file name.
if (own.length) {
  const day = [
    [
      'haldi',
      [
        ['YaQpz', 0.55, 0.62],
        ['alexander', 0.5, 0.5],
        ['beatriz', 0.5, 0.45],
      ],
    ],
    [
      'mehendi',
      [
        ['love-arya', 0.45, 0.45],
        ['jeremy', 0.5, 0.45],
      ],
    ],
    [
      'sangeet',
      [
        ['sammy', 0.48, 0.66],
        ['fotografo', 0.5, 0.6],
        ['nathan', 0.6, 0.55],
      ],
    ],
    [
      'pheras',
      [
        ['amish', 0.55, 0.55],
        ['ikshana', 0.5, 0.66],
        ['sean', 0.5, 0.56],
        ['vidit', 0.5, 0.55],
      ],
    ],
    [
      'reception',
      [
        ['d9RsO', 0.58, 0.36],
        ['eugenia', 0.38, 0.35],
        ['lanty', 0.5, 0.55],
        ['leonardo', 0.42, 0.45],
      ],
    ],
  ];
  const picks = day.flatMap(([chapter, list]) =>
    list.flatMap(([needle, focalX, focalY]) => {
      const n = own.findIndex((file) => file.includes(needle));
      return n < 0 ? [] : [{ n: n + 1, chapter, needle, focalX, focalY }];
    }),
  );
  if (picks.length) {
    const old = await call('GET', `/stories/${first.id}`);
    for (const p of old.photos) await call('DELETE', `/photos/${p.id}`);
    let cover = null;
    for (const { n, chapter, needle, focalX, focalY } of picks) {
      const id = await addPhoto(first.id, n);
      await call('PUT', `/photos/${id}`, { json: { alt: '', chapter, focalX, focalY } });
      if (needle === 'vidit') cover = id;
    }
    await call('PUT', `/stories/${first.id}`, {
      json: {
        categoryId: old.categoryId,
        title: old.title,
        venue: old.venue,
        eventDate: old.eventDate,
        description: old.description,
        featured: true,
        published: true,
        coverPhotoId: cover,
      },
    });
  }
}

// A draft that must never appear on the site.
const draft = await call('POST', '/stories', {
  json: { categoryId: category.Weddings, title: 'Draft that stays hidden' },
});
await addPhoto(draft.id, 11);

for (const [name, text, eventType] of [
  [
    'Placeholder client one',
    'Placeholder testimonial: replace with a real one from a real client.',
    'Wedding',
  ],
  ['Placeholder client two', 'Placeholder testimonial: the studio adds only genuine words here.', 'Sangeet'],
]) {
  await call('POST', '/testimonials', { json: { name, text, eventType } });
}
await call('POST', '/videos', {
  json: { provider: 'youtube', url: 'https://youtu.be/aqz-KE-bpKQ', title: 'Placeholder studio film' },
});
await call('POST', '/videos', {
  json: {
    storyId: first.id,
    provider: 'vimeo',
    url: 'https://vimeo.com/1084537',
    title: 'Placeholder wedding film',
  },
});

// with your own test pictures, a landscape with people reads better here than the ninth file
const aboutPick = own.findIndex((file) => file.includes('vidit'));
const aboutPhotoId = await addPhoto(null, aboutPick < 0 ? 9 : aboutPick + 1, 'Placeholder studio photograph');
if (aboutPick >= 0) {
  await call('PUT', `/photos/${aboutPhotoId}`, {
    json: { alt: 'Placeholder studio photograph', focalX: 0.5, focalY: 0.45 },
  });
}
await call('PUT', '/settings', {
  json: {
    studioName: 'Aarambh Studio',
    tagline: 'Stories told in the light you remember.',
    address: 'Placeholder address, Bhubaneswar, Odisha',
    phone: '+91 90000 00000',
    email: 'hello@aarambh.test',
    whatsapp: '919000000000',
    instagram: '@aarambh.placeholder',
    aboutTitle: 'About the studio',
    aboutBody: 'Placeholder text about the studio.\n\nThe owner replaces this from the dashboard.',
    aboutPhotoId,
    mapsUrl: 'https://maps.google.com/?q=Bhubaneswar',
  },
});
// Placeholder payment details: made-up values, only for local testing. The owner enters the real ones.
await call('PUT', '/payment-settings', {
  json: {
    enabledMethods: ['upi', 'bank', 'cash'],
    upiId: 'placeholder@examplebank',
    upiName: 'Aarambh Studio (placeholder)',
    bankAccountName: 'Aarambh Studio (placeholder)',
    bankAccountNo: '000000000000',
    ifsc: 'DEMO0000001',
    bankName: 'Placeholder Bank',
    holdHours: { upi: 24, bank: 48, cash: 48, admin: 48 },
    refundPolicy: [
      { minDays: 60, pct: 100 },
      { minDays: 30, pct: 50 },
      { minDays: 0, pct: 0 },
    ],
    bookingPrefix: 'AS',
    receiptPrefix: 'AS',
    refundPrefix: 'RN',
    gstin: '',
    gstRateBp: 1800,
    gstInclusive: true,
  },
});
// Placeholder packages, teams and travel zones. Every price is a made-up figure (rupees x 100 = paise).
const rs = (n) => n * 100;
const premium = (await call('POST', '/tiers', { json: { name: 'Premium' } })).id;
const standard = (await call('POST', '/tiers', { json: { name: 'Standard' } })).id;
await call('POST', '/teams', { json: { tierId: premium, name: 'Team A' } });
await call('POST', '/teams', { json: { tierId: standard, name: 'Team B' } });
await call('POST', '/teams', { json: { tierId: standard, name: 'Team C' } });
await call('PUT', '/pricing-settings', {
  json: {
    minLeadDays: 7,
    maxHorizonMonths: 18,
    travelZones: [
      { name: 'Within the city', price: 0 },
      { name: 'Up to 50 km', price: rs(2000) },
      { name: 'Outstation', price: null },
    ],
    advanceMode: 'percent',
    advanceValue: 25,
  },
});
const pkg = {};
for (const [cat, tier, name, base, day, hour, hours, inclusions] of [
  [
    'Weddings',
    standard,
    'Essential',
    95000,
    45000,
    4000,
    6,
    ['One photographer', 'Edited gallery', 'Online delivery'],
  ],
  [
    'Weddings',
    premium,
    'Signature',
    185000,
    90000,
    6000,
    8,
    ['Two photographers', 'Edited gallery', 'Album design'],
  ],
  [
    'Weddings',
    premium,
    'Heirloom',
    320000,
    150000,
    8000,
    10,
    ['Two photographers', 'Cinematic film', 'Printed album'],
  ],
  ['Pre-wedding', standard, 'Half day', 35000, 20000, 3000, 4, ['One photographer', '30 edited photographs']],
  ['Pre-wedding', premium, 'Full day', 60000, 35000, 4000, 8, ['Two locations', '60 edited photographs']],
  ['Haldi and mehendi', standard, 'Ceremony', 40000, 25000, 3000, 4, ['One photographer', 'Edited gallery']],
  ['Sangeet', standard, 'Evening', 55000, 30000, 3500, 5, ['Two photographers', 'Edited gallery']],
  [
    'Maternity',
    standard,
    'Studio session',
    18000,
    10000,
    2000,
    2,
    ['Studio or home', '20 edited photographs'],
  ],
]) {
  pkg[name] = (
    await call('POST', '/packages', {
      json: {
        categoryId: category[cat],
        tierId: tier,
        name,
        basePrice: rs(base),
        extraDayPrice: rs(day),
        extraHourPrice: rs(hour),
        includedHours: hours,
        inclusions,
      },
    })
  ).id;
}
await call('POST', '/addons', {
  json: {
    name: 'Drone',
    description: 'Aerial photographs of the venue',
    pricingType: 'flat',
    unitPrice: rs(12000),
  },
});
await call('POST', '/addons', {
  json: {
    name: 'Second photographer',
    description: 'For the hours you choose',
    pricingType: 'per_hour',
    unitPrice: rs(1200),
  },
});
await call('POST', '/addons', {
  json: {
    name: 'Film crew',
    description: 'A cinematographer on each event day',
    pricingType: 'per_day',
    unitPrice: rs(35000),
  },
});
await call('POST', '/addons', {
  json: {
    name: 'Album pages',
    description: 'Extra pages in the printed album',
    pricingType: 'per_unit',
    unitPrice: rs(1500),
    packageIds: [pkg.Essential, pkg.Signature, pkg.Heirloom],
  },
});
// Premium is closed on one date and takes one booking on another (for tests and for the calendar to show)
await call('POST', '/date-blocks', {
  json: { tierId: premium, date: '2027-03-05', reason: 'Studio holiday', maxBookings: null },
});
await call('POST', '/date-blocks', {
  json: { tierId: standard, date: '2027-03-06', reason: 'One team away', maxBookings: 1 },
});
console.log(
  own.length
    ? `[seed] content added using ${own.length} photos from ${folder}`
    : '[seed] placeholder content added',
);
