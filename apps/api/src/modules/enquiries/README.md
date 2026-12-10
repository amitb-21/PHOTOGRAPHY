# enquiries (API module)

The general contact form: a message to the studio. Nothing is held, nothing is priced (that is a quote request).

## Public API (`index.ts`)

| Export | What it is |
| --- | --- |
| `enquiriesLiveRoutes` | `POST /api/enquiries` (Turnstile, 3 a minute per address) |
| `enquiriesAdminRoutes` | `GET /enquiries?status=`, `PATCH /enquiries/:id` (new, contacted, converted) |

The owner is emailed through the `enquiry.received` event.
