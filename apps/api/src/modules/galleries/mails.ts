/** The words of the gallery emails: facts in, { subject, text } out. Plain text, like the booking emails. */
import { formatDay, formatINR } from '@studio/booking-core';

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

export const photosReady = (f: GalleryFacts, url: string) => ({
  subject: `Your photos are ready (${f.code})`,
  text: `Hello ${f.customerName},\n\nYour photos are ready. You can get them here:\n\n${url}` + sign(f),
});

// ---------------------------------------------------------------- to the owner

export const cancelledWarning = (
  g: { code: string; customerName: string; deleteOn: string },
  link: string,
) => ({
  subject: `Cancelled booking ${g.code}: gallery will be deleted on ${formatDay(g.deleteOn)}`,
  text:
    `The booking of ${g.customerName} (${g.code}) was cancelled. Its online photos will be deleted on ` +
    `${formatDay(g.deleteOn)}. The file names and picks are kept, and your originals are not touched.\n\n${link}`,
});

export const deliveredReminder = (galleries: { code: string; customerName: string }[], link: string) => ({
  subject: `Photo galleries you can delete (${galleries.length})`,
  text:
    `These were delivered over 30 days ago and still take up space:\n\n` +
    galleries.map((g) => `- ${g.customerName} (${g.code})`).join('\n') +
    `\n\nNothing is deleted until you press Delete:\n${link}`,
});

export const storageFull = (percent: number, link: string) => ({
  subject: `Storage is ${percent}% full`,
  text:
    `Your free storage is ${percent}% full. New uploads are refused until it is under 90%.\n\n` +
    `Delete a finished photo gallery to make room:\n${link}`,
});
