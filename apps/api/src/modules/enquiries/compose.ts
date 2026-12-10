import type { Env } from '../../env';
import { hashIp } from '../../lib/iphash';
import { limiterFor } from '../../lib/ratelimit';
import { turnstileFor } from '../../lib/turnstile';
import type { DomainEvents, EventBus } from '../events';
import { createEnquiriesRepository } from './repository';
import { createEnquiriesService } from './service';

export const enquiriesFromEnv = (env: Env, events: EventBus<DomainEvents>) =>
  createEnquiriesService({
    repo: createEnquiriesRepository(env.DB),
    events,
    turnstile: turnstileFor(env),
    limiter: limiterFor(env, 'enquiry'),
    hashIp: (ip) => hashIp(env.IP_HASH_SECRET ?? '', ip),
  });
