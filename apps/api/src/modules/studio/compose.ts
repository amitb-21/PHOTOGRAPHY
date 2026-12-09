import type { Env } from '../../env';
import type { DomainEvents, EventBus } from '../events';
import { mediaBase } from '../media';
import { portfolioFromEnv } from '../portfolio';
import { createStudioRepository } from './repository';
import { createStudioService } from './service';

/** The service wired to this Worker's database; the about-page photo comes from the portfolio module. */
export const studioFromEnv = (env: Env, events: EventBus<DomainEvents>) => {
  const portfolio = portfolioFromEnv(env, events);
  return createStudioService({
    repo: createStudioRepository(env.DB),
    events,
    photos: { isReady: portfolio.photoReady, publicPhoto: portfolio.readyPhoto },
    mediaBase: mediaBase(env),
  });
};
