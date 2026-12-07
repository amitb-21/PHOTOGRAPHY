import { useEffect, useState } from 'react';

type Site = { mediaBase: string; studioName: string };
let site: Promise<Site> | null = null;

/** Where photos are served from, and the studio name (for the watermark). */
export function useSite() {
  const [value, setValue] = useState<Site | null>(null);
  useEffect(() => {
    site ??= fetch('/api/public/site').then((r) =>
      r.ok ? (r.json() as Promise<Site>) : Promise.reject(r.status),
    );
    site.then(setValue).catch(() => (site = null));
  }, []);
  return value;
}

export const thumb = (site: Site | null, id: string) =>
  site ? `${site.mediaBase}/photos/${id}-640.webp` : undefined;
