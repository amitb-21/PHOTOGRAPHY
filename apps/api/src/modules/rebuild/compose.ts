import type { Env } from '../../env';
import { systemClock, type Clock } from '../../lib/clock';
import { createRebuildRepository } from './repository';
import { createRebuildService, urlHook, type RebuildHook } from './service';

/** The service wired to this Worker's real database and deploy hook (tests pass their own hook and clock). */
export const rebuildFromEnv = (env: Env, parts: { hook?: RebuildHook; clock?: Clock } = {}) =>
  createRebuildService({
    repo: createRebuildRepository(env.DB),
    hook: parts.hook ?? urlHook(env.REBUILD_HOOK_URL),
    clock: parts.clock ?? systemClock,
  });
