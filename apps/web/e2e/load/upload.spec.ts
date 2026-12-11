import { expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { link, mkdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { signIn } from '../app';
import { makeGallery } from '../site/galleryKit';

const PHOTOS = Number(process.env.LOAD_PHOTOS ?? 300);
const DIFFERENT = 12;

// recording a trace keeps copies of what is uploaded inside the browser, which would be measured as the app's memory
test.use({ trace: 'off' });

/** Total memory of the test browser's processes, once a second. Only reads; the owner's own browser is left out. */
const SAMPLER = `while ($true) {
  $p = Get-Process | Where-Object { $_.Path -like '*ms-playwright*' }
  $ws = ($p | Measure-Object WorkingSet64 -Sum).Sum
  $own = ($p | Measure-Object PrivateMemorySize64 -Sum).Sum
  [Console]::Out.WriteLine("$ws $own")
  Start-Sleep -Seconds 1
}`;

test('camera-size photos upload within 600 MB of browser memory', async ({ page, baseURL }, info) => {
  test.setTimeout(45 * 60_000);
  test.skip(process.platform !== 'win32', 'memory is sampled with PowerShell');

  // 6000×4000 JPEGs of camera size; 300 names for 12 files (hard links), so the disk holds only about 120 MB
  const dir = info.outputPath('Camera');
  const base = info.outputPath('base');
  await mkdir(dir, { recursive: true });
  await mkdir(base, { recursive: true });
  const sizes: number[] = [];
  for (let n = 0; n < DIFFERENT; n++) {
    const bytes = await sharp({
      create: {
        width: 6000,
        height: 4000,
        channels: 3,
        background: '#808080',
        noise: { type: 'gaussian', mean: 90 + n * 8, sigma: 22 },
      },
    })
      .jpeg({ quality: 86 })
      .toBuffer();
    await writeFile(join(base, `${n}.jpg`), bytes);
    sizes.push(bytes.length / 1e6);
  }
  for (let i = 1; i <= PHOTOS; i++)
    await link(join(base, `${i % DIFFERENT}.jpg`), join(dir, `DSC_${String(i).padStart(4, '0')}.jpg`));
  console.log(`LOAD originals ${Math.min(...sizes).toFixed(1)} to ${Math.max(...sizes).toFixed(1)} MB`);
  expect((await stat(join(dir, 'DSC_0001.jpg'))).size).toBeGreaterThan(7e6);

  const id = await makeGallery(page, baseURL!, info, { photos: 0, selectionLimit: null, extraPrice: 0 });
  await signIn(page, baseURL!);
  await page.goto(`/admin/galleries/${id}`);
  const chooser = page.locator('input[webkitdirectory]');
  await expect(chooser).toBeEnabled();

  const samples: [number, number][] = [];
  const sampler = spawn('powershell', ['-NoProfile', '-Command', SAMPLER]);
  sampler.stdout.on('data', (d: Buffer) => {
    for (const line of d.toString().split('\n')) {
      const [ws, own] = line.trim().split(' ').map(Number);
      if (ws && own) samples.push([ws / 1e6, own / 1e6]);
    }
  });
  try {
    await expect.poll(() => samples.length, { timeout: 60_000 }).toBeGreaterThan(5); // the browser at rest
    const rest = samples.at(-1)!;
    const atRest = samples.length;

    const started = Date.now();
    await chooser.setInputFiles(dir);
    const status = page.locator('.a-progress').getByRole('status');
    await expect(status).toContainText(`${PHOTOS} of ${PHOTOS} in the gallery`, { timeout: 40 * 60_000 });
    const seconds = (Date.now() - started) / 1000;

    const during = samples.slice(atRest);
    const third = Math.floor(during.length / 3);
    const tenth = Math.floor(during.length / 10);
    const peak = (list: [number, number][], i: 0 | 1) => Math.round(Math.max(...list.map((s) => s[i])));
    const use = await (await page.request.get('/api/admin/galleries/storage')).json();
    const report = {
      photos: PHOTOS,
      minutes: +(seconds / 60).toFixed(1),
      secondsPerPhoto: +(seconds / PHOTOS).toFixed(2),
      atRestMB: { workingSet: Math.round(rest[0]), private: Math.round(rest[1]) },
      peakMB: { workingSet: peak(during, 0), private: peak(during, 1) },
      peakByThirdPrivateMB: [0, 1, 2].map((t) => peak(during.slice(t * third, (t + 1) * third), 1)),
      peakByTenthPrivateMB: Array.from({ length: 10 }, (_, t) =>
        peak(during.slice(t * tenth, (t + 1) * tenth), 1),
      ),
      storageUsedMB: +((use as { used: number }).used / 1e6).toFixed(1),
    };
    console.log(`LOAD ${JSON.stringify(report)}`);
    // not flat: Chrome's main process keeps about as much as was sent (0.33 MB a photo). The originals are never kept
    expect(report.peakMB.private).toBeLessThan(600);
  } finally {
    sampler.kill();
  }
});
