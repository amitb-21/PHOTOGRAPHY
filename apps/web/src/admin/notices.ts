import { atom } from 'nanostores';

/** The message shown at the bottom of the screen. Confirmations leave by themselves; errors stay until dismissed. */
export type Notice = { text: string; tone: 'ok' | 'error' } | null;
export const $notice = atom<Notice>(null);
