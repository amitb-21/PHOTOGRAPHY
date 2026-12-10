import { useEffect, useRef } from 'react';

const SITE_KEY = import.meta.env.PUBLIC_TURNSTILE_SITE_KEY as string | undefined;
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      remove: (id: string) => void;
    };
  }
}

/**
 * Cloudflare's human check. Without a site key (local work) it reports a stand-in token, which only a server running
 * in stub mode accepts; production without keys refuses bookings (apps/api/src/lib/turnstile.ts).
 * A token can be used once: a new `round` asks for a fresh one.
 */
export function Turnstile({ onToken, round }: { onToken: (token: string) => void; round: number }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!SITE_KEY) {
      onToken('local');
      return;
    }
    let id = '';
    let gone = false;
    const render = () => {
      if (gone || !host.current || !window.turnstile) return;
      id = window.turnstile.render(host.current, {
        sitekey: SITE_KEY,
        callback: onToken,
        'expired-callback': () => onToken(''),
        'error-callback': () => onToken(''),
      });
    };
    if (window.turnstile) render();
    else {
      let script = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT}"]`);
      if (!script) {
        script = Object.assign(document.createElement('script'), { src: SCRIPT, async: true });
        document.head.appendChild(script);
      }
      script.addEventListener('load', render);
    }
    return () => {
      gone = true;
      if (id) window.turnstile?.remove(id);
    };
  }, [onToken, round]);
  return SITE_KEY ? <div ref={host} /> : null;
}
