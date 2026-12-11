/** The words of the gallery emails: facts in, { subject, text } out. Plain text, like the booking emails. */
import { formatINR } from '@studio/booking-core';

export interface GalleryFacts {
  studio: string;
  customerName: string;
  code: string;
  link: string;
}

const sign = (f: GalleryFacts) => `\n\nWith thanks,\n${f.studio}`;

export const galleryReady = (
  f: GalleryFacts,
  v: { pin: string; selectionLimit: number | null; extraPrice: number },
) => ({
  subject: `Your photos are ready to choose (${f.code})`,
  text:
    `Hello ${f.customerName},\n\n` +
    `Your photos are online. Open the gallery and tap the heart on the ones you want.\n\n` +
    `${f.link}\nPIN: ${v.pin}\n\n` +
    (v.selectionLimit === null
      ? 'You can choose as many as you like.'
      : `Your package includes ${v.selectionLimit} photos.` +
        (v.extraPrice > 0 ? ` Each extra photo is ${formatINR(v.extraPrice)}.` : '')) +
    ' Your choice is saved as you go; send it when you are done.' +
    sign(f),
});
