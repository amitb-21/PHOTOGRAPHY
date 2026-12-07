/** Turn a stored YouTube/Vimeo URL into a privacy-friendly embed URL ('' if no video id can be found). */
export function videoEmbedUrl(provider: 'youtube' | 'vimeo', url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return '';
  }
  const host = u.hostname.replace(/^www\./, '');
  const parts = u.pathname.split('/').filter(Boolean);
  if (provider === 'youtube') {
    let id = '';
    if (host === 'youtu.be') id = parts[0] ?? '';
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      id =
        u.searchParams.get('v') ??
        (['embed', 'shorts', 'live'].includes(parts[0] ?? '') ? (parts[1] ?? '') : '');
    }
    return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : '';
  }
  if (host !== 'vimeo.com' && host !== 'player.vimeo.com') return '';
  const id = parts.find((p) => /^\d{5,12}$/.test(p)) ?? '';
  return id ? `https://player.vimeo.com/video/${id}` : '';
}
