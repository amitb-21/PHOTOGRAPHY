# dashboard (API module)

The owner's figures. Read-only: it never writes.

## Public API (`index.ts`)

| Export | What it is |
| --- | --- |
| `dashboardRoutes` | `GET /summary?month=YYYY-MM`, `GET /waiting`, `GET /calendar?from&to`, `GET /revenue?year=` (mounted under `/api/admin`) |
| `dashboardFromEnv(env, clock?)` | The service wired to the Worker |
| `createDashboardService(deps)` | The service with its dependencies passed in (tests) |

## Rules

- Bookings that count: confirmed, completed, and confirmed ones asking to cancel. Holds do not.
- Booking value and balance due belong to the month of the first event day; money received belongs to the month it arrived.
- Waiting payments and refunds owed are everything open now.
- A booking's value is split equally across its days for the per-team rows.
