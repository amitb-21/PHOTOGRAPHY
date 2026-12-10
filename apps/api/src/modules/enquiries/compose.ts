import type { Env } from '../../env';
import { hashIp } from '../../lib/iphash';
import { memoryLimiter } from '../../lib/ratelimit';
import { turnstileFor } from '../../lib/turnstile';
import type { DomainEvents, EventBus } from '../events';
import { createEnquiriesRepository } from './repository';
import { createEnquiriesService } from './service';

const limiter = memoryLimiter(3, 60); // docs/API.md → rate limits

export const enquiriesFromEnv = (env: Env, events: EventBus<DomainEvents>) =>
  createEnquiriesService({
    repo: createEnquiriesRepository(env.DB),
    events,
    turnstile: turnstileFor(env),
    limiter,
    hashIp: (ip) => hashIp(env.IP_HASH_SECRET ?? '', ip),
  });
