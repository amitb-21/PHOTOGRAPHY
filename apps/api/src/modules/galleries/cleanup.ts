/**
 * Deleting a gallery's online photos, and the daily look at what should be deleted or remembered (DECISIONS #48,
 * #49). Only a cancelled booking's gallery is ever deleted without the owner. Names and picks are always kept.
 */
import { addDays, todayIST } from '@studio/booking-core';
import type { Mailer } from '../../lib/email';
import { STORAGE_LIMIT, STORAGE_TOTAL, type StorageUsage } from '../../lib/storageUsage';
import { cancelledWarning, deliveredReminder, storageFull } from './mails';
import type { GalleriesRepository } from './repository';
import type { GalleryStorage } from './storage';

export const CANCELLED_DAYS = 7;
export const DELIVERED_DAYS = 30;
const REMIND_EVERY = 7 * 86_400_000;

export function createGalleryCleanup(deps: {
  repo: GalleriesRepository;
  storage: GalleryStorage;
  usage: StorageUsage;
  purge: () => Promise<void>;
  mailer: Mailer;
  adminUrl: string;
  now: () => Date;
}) {
  const { repo, storage, usage, mailer, adminUrl, now } = deps;

  async function remove(id: string) {
    // files first: if that fails the gallery stays, and deleting again finishes the job
    await storage.remove(await repo.objectKeys(id));
    await repo.markDeleted(id, now());
    await deps.purge();
    await usage.countGalleries();
  }

  async function tellOwner(mail: { subject: string; text: string }) {
    const { ownerEmails } = await repo.owner();
    for (const to of ownerEmails) {
      try {
        await mailer.send({ to, ...mail });
      } catch (err) {
        console.error('gallery reminder failed:', err instanceof Error ? err.message : err);
      }
    }
  }

  /** What the owner is shown on the home screen. */
  async function alerts() {
    const rows = await repo.watched(new Date(now().getTime() - DELIVERED_DAYS * 86_400_000).toISOString());
    return {
      cancelled: rows
        .filter((r) => r.cancelledAt)
        .map((r) => ({ ...r, deleteOn: addDays(todayIST(new Date(r.cancelledAt!)), CANCELLED_DAYS) })),
      delivered: rows
        .filter((r) => !r.cancelledAt)
        .map((r) => ({ ...r, deliveredOn: todayIST(new Date(r.deliveredAt!)) })),
    };
  }

  return {
    remove,
    alerts,
    async daily() {
      const today = todayIST(now());
      const { cancelled, delivered } = await alerts();
      for (const g of cancelled) {
        if (today < g.deleteOn) await tellOwner(cancelledWarning(g, `${adminUrl}/galleries/${g.id}`));
        else
          await remove(g.id).catch((err) => {
            // it stays, and is tried again tomorrow; the others still get their turn
            console.error(`gallery delete failed:`, err instanceof Error ? err.message : err);
          });
      }
      const due = delivered.filter(
        (g) => !g.remindedAt || now().getTime() - Date.parse(g.remindedAt) >= REMIND_EVERY - 3_600_000,
      );
      if (due.length) {
        await tellOwner(deliveredReminder(due, `${adminUrl}/galleries`));
        await repo.reminded(
          due.map((g) => g.id),
          now(),
        );
      }
      const used = await usage.measure();
      const { warnedAt } = await usage.stored();
      if (used < STORAGE_LIMIT) {
        if (warnedAt) await usage.warned(null);
      } else if (!warnedAt || now().getTime() - Date.parse(warnedAt) >= REMIND_EVERY - 3_600_000) {
        await tellOwner(storageFull(Math.round((used / STORAGE_TOTAL) * 100), `${adminUrl}/galleries`));
        await usage.warned(now().toISOString());
      }
    },
  };
}
export type GalleryCleanup = ReturnType<typeof createGalleryCleanup>;
