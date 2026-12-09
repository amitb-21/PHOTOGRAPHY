import { PaymentError, type PaymentMethod } from './method';

/** The methods this site offers, looked up by id. Adding a method is adding one entry. */
export function createPaymentRegistry(methods: PaymentMethod[]) {
  const byId = new Map<string, PaymentMethod>();
  for (const m of methods) {
    if (byId.has(m.id))
      throw new PaymentError('PAYMENTS_DUPLICATE_METHOD', `Two payment methods use the id "${m.id}"`);
    byId.set(m.id, m);
  }
  return {
    has: (id: string) => byId.has(id),
    get(id: string): PaymentMethod {
      const m = byId.get(id);
      if (!m) throw new PaymentError('PAYMENTS_UNKNOWN_METHOD', `No payment method "${id}"`);
      return m;
    },
    list: (): PaymentMethod[] => [...byId.values()],
  };
}

export type PaymentRegistry = ReturnType<typeof createPaymentRegistry>;
