/**
 * Clears the gallery photos' web address from Cloudflare's cache after photos are deleted. A failure is logged and
 * nothing else happens: the copies expire by themselves within a day.
 */
export async function purgeGalleryCache(
  env: { GALLERY_MEDIA_URL?: string; CF_ZONE_ID?: string; CF_PURGE_TOKEN?: string },
  fetcher: typeof fetch = fetch,
) {
  const base = env.GALLERY_MEDIA_URL ?? '';
  if (!base.startsWith('https://')) return; // local development: nothing is cached in front
  if (!env.CF_ZONE_ID || !env.CF_PURGE_TOKEN) {
    console.error('cache purge skipped: CF_ZONE_ID or CF_PURGE_TOKEN is not set');
    return;
  }
  try {
    const res = await fetcher(`https://api.cloudflare.com/client/v4/zones/${env.CF_ZONE_ID}/purge_cache`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.CF_PURGE_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ hosts: [new URL(base).host] }),
    });
    if (!res.ok) console.error(`cache purge failed: HTTP ${res.status}`);
  } catch (err) {
    console.error('cache purge failed:', err instanceof Error ? err.message : err);
  }
}
