import { atom } from 'nanostores';

/** Who is signed in. `undefined` while the server is still being asked, `null` when nobody is. */
export type Session = { email: string } | null | undefined;
export const $session = atom<Session>(undefined);

/** The session ended (expired or revoked): show the sign-in screen. */
export const signedOut = () => $session.set(null);
