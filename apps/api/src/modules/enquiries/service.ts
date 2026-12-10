import type { EnquiryBody, EnquiryStatus } from '@studio/shared';
import { nanoid } from 'nanoid';
import { ApiError } from '../../lib/http';
import type { Limiter } from '../../lib/ratelimit';
import type { Turnstile } from '../../lib/turnstile';
import type { DomainEvents, EventBus } from '../events';
import type { EnquiriesRepository } from './repository';

export function createEnquiriesService(deps: {
  repo: EnquiriesRepository;
  events: EventBus<DomainEvents>;
  turnstile: Turnstile;
  limiter: Limiter;
  hashIp: (ip: string) => Promise<string>;
}) {
  const { repo, events } = deps;
  return {
    async send(body: EnquiryBody, ip: string) {
      const hit = await deps.limiter.hit(ip);
      if (!hit.ok)
        throw new ApiError(
          429,
          'ENQUIRIES_RATE_LIMITED',
          'Too many messages from this connection. Please wait a minute and try again.',
          { retryAfter: hit.retryAfter },
          { 'Retry-After': String(hit.retryAfter) },
        );
      if (!(await deps.turnstile.verify(body.turnstileToken, ip)))
        throw new ApiError(
          403,
          'ENQUIRIES_CHECK_FAILED',
          'We could not confirm you are not a robot. Please try again.',
        );
      const id = nanoid();
      const { turnstileToken: _used, ...enquiry } = body;
      await repo.insert(id, enquiry, await deps.hashIp(ip));
      await events.emit('enquiry.received', { enquiryId: id });
      return { ok: true as const };
    },
    list: async (status?: EnquiryStatus) => ({ items: await repo.list(status) }),
    async setStatus(id: string, status: EnquiryStatus) {
      if (!(await repo.setStatus(id, status)))
        throw new ApiError(404, 'COMMON_NOT_FOUND', 'That enquiry was not found.');
      return { ok: true as const };
    },
  };
}
