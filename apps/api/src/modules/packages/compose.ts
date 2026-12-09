import type { Env } from '../../env';
import { systemClock, type Clock } from '../../lib/clock';
import type { DomainEvents, EventBus } from '../events';
import { createPackagesRepository } from './repository';
import { createPackagesService } from './service';

/** The service wired to this Worker's database (tests may replace the clock). */
export const packagesFromEnv = (env: Env, events: EventBus<DomainEvents>, clock: Clock = systemClock) =>
  createPackagesService({ repo: createPackagesRepository(env.DB), events, clock });
