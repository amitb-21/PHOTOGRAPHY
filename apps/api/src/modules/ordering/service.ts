import { ApiError } from '../../lib/http';
import type { DomainEvents, EventBus } from '../events';
import { ORDERING_NOT_FOUND } from './errors';
import type { OrderedTable, OrderingRepository } from './repository';

export function createOrderingService({
  repo,
  events,
}: {
  repo: OrderingRepository;
  events: EventBus<DomainEvents>;
}) {
  return {
    /** Puts the rows in the given order. Every id must exist. */
    async reorder(table: OrderedTable, ids: string[]) {
      if ((await repo.countExisting(table, ids)) !== ids.length)
        throw new ApiError(404, ORDERING_NOT_FOUND, 'Some ids do not exist');
      await repo.apply(table, ids);
      await events.emit('site.changed', { reason: 'order changed' });
    },
  };
}
