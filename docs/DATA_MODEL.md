# DATA MODEL — D1 (SQLite) via Drizzle

Conventions: `id` = text (ULID/nanoid) unless noted. Money = integer **paise**. Event dates = `TEXT 'YYYY-MM-DD'` (IST). Timestamps = `TEXT` UTC ISO. Booleans = integer 0/1.

## Tables

| Table | Key fields | Notes |
|---|---|---|
| `settings` | studio_name, address, phone, email, whatsapp, instagram, upi_id, upi_name, bank_account_name, bank_account_no, ifsc, bank_name, advance_mode (`percent`/`fixed`), advance_value (int: percent or paise), refund_policy (JSON: [{minDays, pct}]), hold_hours (JSON per method), enabled_methods (JSON array), gstin (nullable), tax_rate_bp (basis points), prices_include_tax, receipt_prefix, refund_prefix, receipt_fy (e.g. '2026-27'), next_receipt_no (int, resets each 1 April), next_refund_no (int, resets each 1 April), min_lead_days (default 7), max_horizon_months (default 18), travel_zones (JSON: [{name, price}]; price is paise, or null when the studio quotes that zone by hand), rebuild_pending (0/1), price_version (int, +1 on any package/add-on/advance change), last_rebuild_at | Single row (id = 1) |
| `admin_users` | email (unique), password_hash, password_salt, iterations, created_at, updated_at | One owner. `iterations` is per user so the cost can change later |
| `sessions` | id (sha256 of the cookie token), admin_id, expires_at, created_at | Cookie session; the token itself is never stored |
| `password_reset_tokens` | admin_id, token_hash (unique), expires_at (30 min), used_at | Single use |
| `login_failures` | subject (`ip:` / `email:`), at | Failed logins only; cleared on success; hourly cron deletes rows older than 1 h |
| `categories` | name, slug (unique), sort_order, visible, cover_photo_id (nullable, no FK; cleared in code when the photo is deleted) | Event types |
| `stories` | category_id, title, slug (unique), venue, event_date, description, cover_photo_id, sort_order, published, featured, created_at, updated_at | One page per event |
| `photos` | story_id (nullable), r2_key_base, width, height, alt, sort_order, status (`pending`/`ready`), focal_x, focal_y, chapter (nullable), created_at | `id` = the upload `photoBase` (nanoid). Sizes stored as `<base>-640.webp`, `-960`, `-1280`, `-2048` (960 added 2026-12-10; `pnpm --filter web photos:backfill-960` makes it for older photos). `pending` = slot issued, uploads allowed (width/height are 0 until complete); `ready` = registered, uploads refused. Pending rows older than 24 h are deleted by the hourly cron with their R2 objects. Public and admin lists show `ready` only. `focal_x`/`focal_y` (0–1, default 0.5 / 0.35) say what stays in view when a fixed-shape slot crops. `chapter` is `haldi`, `mehendi`, `sangeet`, `pheras`, `reception` or null (checked by the API schema) |
| `videos` | story_id or category_id, provider (youtube/vimeo), url, title, sort_order | |
| `testimonials` | name, text, event_type, sort_order, visible | Real ones only |
| `tiers` | name, sort_order | e.g. Premium, Standard |
| `teams` | tier_id, name, active | Count of active teams per tier = daily capacity |
| `packages` | category_id, tier_id, name, base_price, extra_day_price, extra_hour_price, included_hours, photos_included (nullable: starts a photo gallery), inclusions (JSON), advance_mode_override (nullable), advance_value_override (nullable), visible, sort_order | Base price covers the first event day and `included_hours` on it. Each further distinct date adds `extra_day_price`; each hour beyond `included_hours` adds `extra_hour_price`, on every day |
| `addons` | name, description, pricing_type (`flat`/`per_hour`/`per_unit`/`per_day` (travel is via settings.travel_zones)), unit_price, visible, sort_order | `flat` once; `per_unit` price × qty; `per_hour` price × hours × days; `per_day` price × days |
| `package_addons` | package_id, addon_id | Which packages offer an add-on. An add-on with no rows is offered with every package |
| `date_blocks` | tier_id, date, reason, max_bookings (nullable) | Owner closes a tier on a date (`max_bookings` null) or lowers that day's limit. UNIQUE(tier_id, date). Capacity = `min(active teams, max_bookings)`, or the active teams when no row exists |
| `customers` | name, phone (normalised; indexed), email | One row per phone, holding the latest name and email |
| `quote_requests` | name, phone, email, event_type, dates (JSON), location, notes, status (`new`/`booked`/`declined`), booking_id, ip_hash, handled_at | A custom-quote request from /book. **Holds no capacity, takes no payment.** The owner turns it into a booking (Phase 3 step 3.5). Never deleted once a booking points to it |
| `rate_windows` | key (PK), window_start, count, locked_until (epoch ms) | Rate-limit counters longer than a minute (DECISIONS #37). The key is a group plus the HMAC of the address, or booking and action. Dropped by the hourly cron once old and unlocked |
| `booking_changes` | booking_id, kind (`advance`/`price`), admin_id, before (JSON), after (JSON), reason, created_at | Who changed a booking's advance or price, when and why. Custom advance (per booking) and billing adjustments are logged here |
| `bookings` | code (unique), customer_id, customer_name, customer_email (frozen at creation), package_id, package_price (frozen), price_version (at booking), status, estimate_total, final_total (nullable = override), advance_due, payment_method, hold_expires_at, refund_policy_snapshot (JSON), status_before_cancel_request, cancel_reason, cancel_requested_at, cancelled_at, notes, created_at, updated_at | |
| `booking_days` | booking_id, date, event_labels (JSON, e.g. ["Haldi","Sangeet"]), hours, tier_id, team_id (nullable), state (`held`/`confirmed`/`released`) | **One row per distinct date per booking = one team slot.** Several events on the same date share that day's team. UNIQUE(booking_id, date) |
| `booking_addons` | booking_id, addon_id, qty, unit_price, line_total, travel_zone (nullable) | Prices frozen at booking time |
| `payments` | booking_id, method (`upi`/`bank`/`cash`/`razorpay`), amount, utr, screenshot_r2_key, status, verified_at, rejected_reason, external_id (razorpay) | |
| `receipts` | payment_id, number (unique), type (`receipt`/`tax_invoice`), taxable_amount, tax_amount, issued_at | Continuous series |
| `refunds` | booking_id, number (unique, refund-note series), suggested_amount, amount, method (`upi`/`bank`/`cash`/`razorpay`), utr, status (`pending`/`refunded`), refunded_at, note | Subtracted in ledger/totals |
| `reschedule_requests` | booking_id, proposed_days (JSON), status (`open`/`accepted`/`declined`), created_at | |
| `enquiries` | name, phone, email (optional), event_type, date, venue, budget, message, status (`new`/`contacted`/`converted`), ip_hash, created_at | migration `0011`; index on status + created_at |
| `galleries` | booking_id, pin_enc, pin_version, selection_limit (null = unlimited), extra_price, downloads, status (`open`/`submitted`/`deleted`), submitted_at, extra_charged, delivery_url, delivered_at, reminded_at | migration `0013`. One live gallery per booking (partial unique index). `extra_charged` is this gallery's money inside the booking's total |
| `gallery_photos` | gallery_id, path (folder and file name), path_key (lower case, unique per gallery), object_key (random, 128+ bits), width, height, bytes, status (`pending`/`ready`) | Preview and thumbnail only; originals stay with the studio |
| `selections` | photo_id (PK), gallery_id, print_size, quantity, selected_at | The customer's picks; the owner adds print sizes later |
| `storage_state` | gallery_bytes, other_bytes, warned_at | One row: storage used, for the meter and the 90% block |

**Migration 0007 (Phase 3) — what the rows above gained:**
- `settings`: `upi_id`, `upi_name`, `bank_account_name`, `bank_account_no`, `ifsc`, `bank_name`; `enabled_methods` (JSON, default all three); `hold_hours` (JSON `{upi:24, bank:48, cash:48, admin:48}`; `admin` = hold on a booking the owner creates); `refund_policy` (JSON tiers, default >60 d 100%, 30–60 d 50%, else 0%); `booking_prefix` (code prefix, 2–4 chars), `receipt_prefix` (1–3), `refund_prefix`; the two counters `receipt_fy`/`next_receipt_no` and `refund_fy`/`next_refund_no`; `gstin` (empty = receipt mode), `gst_rate_bp` (1800 = 18%), `gst_inclusive`. All empty or default until the owner sets them; seed data carries placeholders only.
- `bookings`: `source` (`public`/`admin`), `quote_request_id`, `advance_mode`/`advance_value` (how the advance was worked out; a custom advance changes these and `advance_due`, and is logged in `booking_changes`), `lines_snapshot` (JSON of the estimate lines, for receipts), `ip_hash` (SHA-256, for the 2-unpaid limit; the address is never stored).
- `booking_addons`: also `name` (frozen), `addon_id` is set to null if the add-on is later deleted.
- `payments`: `kind` (`advance`/`balance`), `paid_on` (cash date), `note`, `verified_by`. Index on `utr` (the same UTR on two bookings is a warning for the owner, not an error).
- `receipts`: `snapshot` (JSON: studio details, totals, discount, paid, balance at issue; a receipt never changes afterwards).
- `refunds`: `number` is null until the refund is marked paid (so numbers never skip).
- `reschedule_requests`: `proposed_days` JSON `[{ date, label }]`, `decided_at`.

Indexes: `booking_days(date, tier_id, state)`, `bookings(status, hold_expires_at)`, `payments(status)`, `stories(category_id, published, sort_order)`, `photos(story_id, sort_order)`.

## Statuses

**Booking:** `pending_payment` → `payment_submitted` → `confirmed` → `completed`; side exits `cancelled`, `expired`.
- `payment_submitted` is used **only for the first (advance) payment** before confirmation. Balance payments on a `confirmed` booking create a `submitted` payment row (shown in the verification queue) but **do not change booking status**.
- `pending_payment` → customer cancels → `cancelled` immediately (nothing paid, no refund), days released.
- `cancellation_requested` (from `payment_submitted` or `confirmed`) → `cancelled`, or back to `status_before_cancel_request` on decline.
- `completed`: daily cron sets `confirmed` → `completed` the day after the last event day (IST). Owner can also mark it manually. Payment status stays independent.
- `payment_submitted` + reject → back to `pending_payment` (if hold valid) else `expired`.

**Payment:** `submitted` → `verified` | `rejected`. Cash is created directly as `verified` by owner.

**Derived payment status (not stored):** `net_paid = Σ verified payments − Σ refunds with status 'refunded'`, compared with `final_total ?? estimate_total`:
`unpaid` (0) · `advance_paid` (≥ advance_due, < total) · `partly_paid` (> 0, < advance_due) · `fully_paid` (≥ total).

## Atomic capacity check (pattern) — decided

D1 `batch()` runs as one transaction: if any statement errors, the whole batch rolls back. Use a **guard table** that forces an error when any requested date is over capacity:

```sql
CREATE TABLE capacity_guard (ok INTEGER NOT NULL CHECK (ok = 1));
```

Batch, in order:
1. `INSERT INTO bookings (...)`
2. `INSERT INTO booking_days (...)` — one row per distinct date (unconditional)
3. Guard — fails the CHECK (→ rollback of 1–2) if any date of this booking is now over capacity:
```sql
INSERT INTO capacity_guard (ok)
SELECT 0 WHERE EXISTS (
  SELECT 1 FROM booking_days nd
  WHERE nd.booking_id = :booking_id AND (
    (SELECT COUNT(*) FROM booking_days d JOIN bookings b ON b.id = d.booking_id
      WHERE d.tier_id = nd.tier_id AND d.date = nd.date
        AND (d.state = 'confirmed' OR (d.state = 'held' AND b.hold_expires_at > :now)))
    + (SELECT COUNT(*) FROM date_blocks k WHERE k.tier_id = nd.tier_id AND k.date = nd.date)
  ) > (SELECT COUNT(*) FROM teams t WHERE t.tier_id = nd.tier_id AND t.active = 1)
);
```
**Phase 2 change (owner's request, 2026-12-09):** a `date_blocks` row now means "closed" when `max_bookings` is NULL and "at most N" otherwise. Phase 3's guard compares the days taken with `MIN(active teams, max_bookings)` (0 when closed) instead of adding a block count. `packages/shared/src/capacity.ts` (`dayCapacity`) is the same rule and is what the availability endpoint already uses.

A guard error → API returns `409 slot_taken`. Holds past `hold_expires_at` **never count** toward capacity, even before the hourly cron tidies them up; the availability endpoint uses the same rule. Reschedule uses the same pattern (release old days + insert new days + guard in one batch).

Tests: two concurrent bookings for the last slot → exactly one succeeds; a multi-day booking where one date is full → nothing is written; an expired hold doesn't block.

## Receipt and refund-note numbering — decided

- **Financial-year series** (1 April – 31 March, IST), format `PREFIX/YY-YY/NNNN`, e.g. `AS/26-27/0042`, **max 16 characters** (keep prefixes ≤ 3 chars). Same format in receipt and tax-invoice mode. Refund notes use `refund_prefix` (e.g. `RN/26-27/0003`).
- In the verify batch: if `receipt_fy` ≠ current FY → reset counter and update `receipt_fy`; then `UPDATE settings SET next_receipt_no = next_receipt_no + 1 WHERE id = 1 RETURNING next_receipt_no - 1 AS n`. Numbers are allocated only on verify, so rejections never skip numbers.
- Confirm the final format with the studio's accountant before launch (open question #10).

## Refund suggestion

`days = first_event_day − today (IST)`; pick the tier with the largest `minDays ≤ days` from the booking's `refund_policy_snapshot`; `suggested = floor(verified_paid × pct / 100)`. Pure function in `packages/shared/refund.ts`, tested.

## Hold expiry (cron, hourly)

```sql
UPDATE bookings SET status = 'expired', updated_at = :now
 WHERE status = 'pending_payment' AND hold_expires_at < :now;
UPDATE booking_days SET state = 'released'
 WHERE booking_id IN (SELECT id FROM bookings WHERE status = 'expired') AND state = 'held';
```
- Rate limiting uses Cloudflare (WAF rule + Workers binding), never D1 writes. The only D1 rows written for abuse control are `login_failures` (failed admin logins; see DECISIONS.md → Phase 1 decisions).
