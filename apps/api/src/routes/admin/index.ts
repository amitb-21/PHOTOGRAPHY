import { Hono } from 'hono';
import type { Env } from '../../env';
import { requireAdmin } from '../../lib/session';
import { catalog } from './catalog';
import { content } from './content';
import { photos } from './photos';
import { rebuild } from './rebuild';
import { stories } from './stories';

/** Everything here needs a signed-in admin. Mounted after /api/admin/auth, which stays open. */
export const adminApi = new Hono<{ Bindings: Env; Variables: { adminId: string } }>();
adminApi.use('*', requireAdmin);
adminApi.route('/', content);
adminApi.route('/', catalog);
adminApi.route('/', stories);
adminApi.route('/', photos);
adminApi.route('/', rebuild);
