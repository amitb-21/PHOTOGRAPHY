import { createApp } from './app';
import { runScheduled } from './cron';
import type { Env } from './env';

const app = createApp();

export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runScheduled(event.cron, env));
  },
} satisfies ExportedHandler<Env>;
