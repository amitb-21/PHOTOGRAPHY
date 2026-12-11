import type { Env } from './env';
import { photoKeys } from './modules/media';
import { bookingsFromEnv, completePast } from './modules/bookings';
import { createDomainBus } from './modules/events';
import { notificationsFromEnv } from './modules/notifications';
import { rebuildFromEnv } from './modules/rebuild';
import { galleryCleanupFromEnv } from './modules/galleries';
import { createStorageUsage } from './lib/storageUsage';
import { purgeWindows } from './lib/ratelimit';

/** 08:30 India time: finished events are marked completed, and the owner is reminded of payments waiting too long. */
export const DAILY_CRON = '0 3 * * *';
export const PENDING_PHOTO_TTL_MS = 24 * 3_600_000;
export const LOGIN_FAILURE_TTL_MS = 3_600_000;

/** Hourly: purge abandoned upload slots (rows + R2 objects), stale login failures and rate-limit counters. */
export async function housekeeping(env: Env, now = new Date()) {
  const cutoff = new Date(now.getTime() - PENDING_PHOTO_TTL_MS).toISOString();
  const stale = await env.DB.prepare(
    "SELECT id, r2_key_base AS base FROM photos WHERE status = 'pending' AND created_at < ?",
  )
    .bind(cutoff)
    .all<{ id: string; base: string }>();
  for (const p of stale.results) {
    await env.BUCKET.delete(photoKeys(p.base)); // before the row: if this throws, the row stays and the next run retries
    await env.DB.prepare("DELETE FROM photos WHERE id = ? AND status = 'pending'").bind(p.id).run();
  }
  const failures = await env.DB.prepare('DELETE FROM login_failures WHERE at < ?')
    .bind(new Date(now.getTime() - LOGIN_FAILURE_TTL_MS).toISOString())
    .run();
  await purgeWindows(env.DB, now.getTime());
  return { pendingPhotosDeleted: stale.results.length, loginFailuresDeleted: failures.meta.changes ?? 0 };
}

export async function runScheduled(cron: string, env: Env) {
  if (cron === '0 * * * *') {
    await housekeeping(env);
    await createStorageUsage(env.DB, [env.BUCKET, env.PROOFS]).measure();
    await bookingsFromEnv(env, createDomainBus()).expireHolds();
  }
  if (cron === DAILY_CRON) {
    await completePast(env.DB, new Date());
    await notificationsFromEnv(env).dailyReminder();
    await galleryCleanupFromEnv(env).daily();
  }
  if (cron === '*/5 * * * *') await rebuildFromEnv(env).runPending();
}
