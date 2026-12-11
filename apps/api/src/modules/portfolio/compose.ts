import type { Env } from '../../env';
import { systemClock } from '../../lib/clock';
import { createStorageUsage } from '../../lib/storageUsage';
import type { DomainEvents, EventBus } from '../events';
import { coverFrom, createMediaStorage, publicPhoto } from '../media';
import { createPortfolioRepository } from './repository';
import { createPortfolioService } from './service';

/** The service wired to this Worker's database and bucket. */
export const portfolioFromEnv = (env: Env, events: EventBus<DomainEvents>) =>
  createPortfolioService({
    repo: createPortfolioRepository(env.DB),
    media: createMediaStorage(env.BUCKET),
    events,
    clock: systemClock,
    room: () => createStorageUsage(env.DB, []).refuseWhenFull(),
    present: (p) => publicPhoto(env, p),
    presentCover: (r) => coverFrom(env, r),
  });
