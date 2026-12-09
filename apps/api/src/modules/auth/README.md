# auth (API module)

Admin sign-in for the one studio owner: password login with lockout, session cookie, password reset by email, change password. Customers never log in.

## Public API (`index.ts`)

| Export | What it is |
| --- | --- |
| `authRoutes` | Hono routes mounted at `/api/admin/auth` (login, logout, me, change-password, reset request/confirm) |
| `requireAdmin`, `originCheck` | Middleware: signed-in check (sets `adminId`); Origin check on every mutating admin request |
| `authFromEnv(env)`, `createAuthService({ repo, clock, mailer, limiter })` | The service, wired or with your own parts |
| `hashPassword`, `MAX_ITERATIONS` | WebCrypto PBKDF2 helpers (used by the dev seed route and tests) |

## Error codes

`AUTH_UNAUTHORIZED` (401), `AUTH_BAD_ORIGIN` (403), `AUTH_RATE_LIMITED` (429), `AUTH_LOCKED` (429), `AUTH_INVALID_CREDENTIALS` (401), `AUTH_INVALID_TOKEN` (400).

## Dependencies

`lib/http` (ApiError), `lib/clock`, `lib/email` (Mailer port), `lib/ratelimit`, D1 tables `admin_users`, `sessions`, `login_failures`, `password_reset_tokens`.

## Config

`ENV`, `ALLOWED_ORIGINS` (comma list, for the Origin check), Resend key for reset emails.

## Copy it into another project

Copy the folder and `lib/clock.ts`, `lib/email.ts`, `lib/ratelimit.ts`, `lib/http.ts`; create the four tables (migrations); mount `authRoutes` and `originCheck` in your composition root.
