// auth: admin sign-in, sessions, password reset, and the guards other routes use. See README.md.
export { authRoutes } from './routes';
export { requireAdmin, originCheck } from './session';
export { authFromEnv } from './compose';
export {
  createAuthService,
  LOCKOUT_FAILURES,
  LOCKOUT_WINDOW_MS,
  RESET_TTL_MS,
  SESSION_DAYS,
} from './service';
export type { AuthService } from './service';
export { hashPassword, verifyPassword, DEFAULT_ITERATIONS, MAX_ITERATIONS } from './crypto';
export { cookieSecure } from './session';
