import type { Env } from '../../env';
import { systemClock, type Clock } from '../../lib/clock';
import { mailerFor, type Mailer } from '../../lib/email';
import { limiterFor, type Limiter } from '../../lib/ratelimit';
import { createAuthRepository } from './repository';
import { createAuthService } from './service';

/** The service wired to this Worker's database, mail and limiter (tests may replace the parts). */
export const authFromEnv = (env: Env, parts: { clock?: Clock; mailer?: Mailer; limiter?: Limiter } = {}) =>
  createAuthService({
    repo: createAuthRepository(env.DB),
    clock: parts.clock ?? systemClock,
    mailer: parts.mailer ?? mailerFor(env),
    limiter: parts.limiter ?? limiterFor(env, 'login'),
  });
