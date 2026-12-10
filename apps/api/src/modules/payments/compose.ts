import type { Env } from '../../env';
import { createPaymentSettingsRepository } from './repository';
import { createPaymentsService } from './service';

/** The service wired to this Worker's database. */
export const paymentsFromEnv = (env: Env) =>
  createPaymentsService({ repo: createPaymentSettingsRepository(env.DB) });
