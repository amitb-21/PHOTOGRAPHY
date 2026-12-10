import type { Env } from '../../env';
import { systemClock, type Clock } from '../../lib/clock';
import { createDashboardRepository } from './repository';
import { createDashboardService } from './service';

export const dashboardFromEnv = (env: Env, clock: Clock = systemClock) =>
  createDashboardService({ repo: createDashboardRepository(env.DB), clock });
