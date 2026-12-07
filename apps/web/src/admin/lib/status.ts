/** What the owner is told after a save. `state` is GET /api/admin/rebuild (null if it could not be read). */
export function siteMessage(state: { pending: boolean } | null) {
  if (!state) return 'Saved. The site will update shortly.';
  // pending: a build started moments ago (or failed to start), so this change goes out with the next 5-minute run
  return state.pending
    ? 'Saved. The site updates in about 7 minutes.'
    : 'Saved. The site updates in about 2 minutes.';
}

export function videoProvider(url: string): 'youtube' | 'vimeo' | null {
  try {
    const host = new URL(url.trim()).hostname.replace(/^(www|m)\./, '');
    if (['youtube.com', 'youtu.be', 'youtube-nocookie.com'].includes(host)) return 'youtube';
    if (host === 'vimeo.com' || host === 'player.vimeo.com') return 'vimeo';
  } catch {
    /* not a link */
  }
  return null;
}

/** New array with the item at `from` moved to `to`. */
export function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
