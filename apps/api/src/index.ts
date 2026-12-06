import { createApp } from './app';
import type { Env } from './env';

const app = createApp();

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, _env: Env, _ctx: ExecutionContext) {
    // wired in the rebuild + housekeeping steps
  },
} satisfies ExportedHandler<Env>;
