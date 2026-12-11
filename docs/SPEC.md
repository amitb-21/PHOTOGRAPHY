# SPEC — Features

## Users

- **Customer:** browses, estimates, books, pays, downloads receipts; later selects photos.
- **Studio owner:** single admin login. Manages everything.

## 1. Public site (static, rebuilt on admin save)

- **Home:** hero photo/showreel, event types, featured stories (arc carousel), testimonials, "Check availability" CTA.
- **Portfolio by category.** Categories are created, renamed, ordered and hidden by the owner (Weddings, Pre-wedding, Engagement, Haldi, Mehendi, Sangeet, Reception, Birthdays, Corporate, Maternity, Baby…).
- **Stories:** one page per event — photos, couple names, venue, date, short text. Couples hire studios after seeing a full wedding, not single photos.
- **Films:** embedded YouTube/Vimeo.
- **Packages:** per event type; prices shown; inclusions listed.
- **About / team, contact,** Google Maps embed, Instagram links.
- **WhatsApp click-to-chat** (`https://wa.me/<number>?text=...`) and **click-to-call** on every page. In India most enquiries come via WhatsApp.
- **Enquiry form:** name, phone, event type, date, city/venue, budget range.
- **Mobile-first**, lazy-loaded WebP with `srcset`, local SEO (titles, meta, Open Graph, sitemap, alt text, LocalBusiness structured data).
- **Dark/light mode:** follows system by default, toggle in header (iris transition).

## 2. Portfolio management (admin)

- Bulk upload. In the browser: resize to web sizes (640, 960, 1280, 2048 px long edge), convert to WebP, strip EXIF/location (canvas re-encode does this), optional watermark.
- Upload through the API Worker, which streams files into R2; then register photo rows via API.
- Create stories, assign to categories, set cover, drag-to-reorder, publish/hide.
- Edit testimonials, about text, contact details, WhatsApp number.
- Saving published content triggers a site rebuild (Cloudflare Pages deploy hook); live in ~1–2 min.

## 3. Packages and cost estimator

- Packages per event type (category), each linked to a **team tier**; base price; included hours; optionally how many photos the customer may choose; inclusions list.
- **Add-ons** set by owner: extra hours, second photographer, drone, video/film, album pages, etc. Pricing types: `flat`, `per_hour`, `per_unit`, `per_day` (counts **distinct event dates**).
- **Hours are per event day.** Each package's included hours apply per day; extra hours are priced per day.
- **Travel uses zones**, not km: owner defines zones in settings (e.g. "Within city ₹0", "Up to 50 km ₹2,000", "Outstation — quoted"); the customer picks one. "Quoted" zones add a note and the owner sets the amount with the price override.
- **Booking window:** dates must be at least `min_lead_days` ahead (default 7) and at most `max_horizon_months` ahead (default 18), both set by the owner.
- Customer picks event type → package → event days → hours → add-ons; estimate updates live.
- Owner can **override the final price** on any booking (custom quote) and send a payment link for the new amount.
- Pricing logic lives in `packages/shared` as pure, tested functions; the API recomputes server-side (never trust client totals).

### Price changes vs. in-flight bookings (rebuild lag)

The static site rebuilds ~1–2 min after an admin save, so a customer can see an old price. Rules:
1. **Static pages never decide a price.** Package pages show the built price, then fetch live prices from the API after load and replace the number (stale window ≈ 0).
2. **Estimator and booking always use live API prices**, never build-time data.
3. **Price version:** any change to packages/add-ons/advance % increments `settings.price_version`. `POST /api/estimate` returns `{ total, priceVersion }`.
4. **Booking submits the version it was shown** (`priceVersion`, `expectedTotal`). If the server's recomputed total differs → `409 price_changed` with old and new totals. The booking page shows "Price updated from ₹X to ₹Y — confirm to continue"; the customer must confirm again. No booking is ever created at a price the customer didn't see.
5. **Bookings freeze prices** at creation (package price and add-on prices copied into the booking). Later rate changes never affect existing bookings; only the owner can change one, via price override.
6. **No grace period:** the customer always confirms the current price. Studios can negotiate by phone and use the owner's price override.
7. Admin price-edit screen shows: "Applies to new bookings only. N bookings in progress keep their current price."

## 4. Booking and capacity

- Owner creates **teams** and assigns each a **tier** (e.g. Premium × 1, Standard × 1).
- **Capacity per tier per date** = active teams in tier − booked/held days on that date − owner date blocks.
- **Multi-day bookings:** one booking holds several event days (haldi, wedding, reception…); each day uses one team slot of the package's tier.
- **Slot hold** while payment is pending. Hold length per payment method (default UPI 24 h, bank transfer 48 h; owner-editable). Expired holds release automatically (hourly cron).
- Owner can block a tier on a date and assign a specific team to a booking day.
- Customer gets a booking page `/booking/<code>` with status, instructions, receipts.

## 5. Payments

- **Advance amount** set by owner: either a **percentage** (default 25%) or a **fixed amount**, globally, with an optional per-package override. Balance collected later.
- **Methods**, each switched on/off in settings:
  - **UPI:** app link on mobile using `upi://pay?pa=<vpa>&pn=<name>&am=<amount>&cu=INR&tn=<booking code>`; QR (same string) on desktop.
  - **Bank transfer:** account name, number, IFSC, bank with copy buttons; booking code in remarks.
  - **Cash:** recorded by owner in dashboard.
  - **Razorpay (Phase 7, optional):** automatic confirmation via signature-checked webhook.
- Customer submits **UTR/reference number** + optional screenshot.
- Owner verifies against the bank statement (never the screenshot alone) → **Verify** or **Reject**.
- **Balance payment link** sent from dashboard (WhatsApp/email) → opens booking page with the balance amount.

## 6. Receipts

- Generated on every verified payment: receipt number (one continuous series), studio details, customer, event dates, total, amount paid, balance due, payment mode, UTR.
- **GST is a setting:** no GSTIN → "Payment receipt"; GSTIN entered → "Tax invoice" with tax breakup; owner sets rate and whether prices include tax. Confirm exact invoice fields with the studio's accountant before launch.
- PDF generated **in the browser** (pdf-lib). Downloadable by customer and owner; link emailed on verification.

## 6a. Cancellation and refunds

- Customer taps **Request cancellation** on `/booking/<code>` with a reason → status `cancellation_requested`; owner notified.
- **Refund policy is set by the owner** in settings as tiers of *days before the first event day → % of paid amount refunded* (e.g. >60 days 100%, 30–60 days 50%, <30 days 0%; owner edits days and percentages). Policy shown to customers before booking and **copied onto each booking** so later edits don't change existing bookings.
- Owner sees the suggested refund, can approve as-is or change the amount, or decline the request (back to previous status).
- On approval: booking `cancelled`, **all its days released immediately**, refund record created (`pending`).
- Owner pays refund by UPI/bank, marks **Refunded** with UTR → customer email + **refund note PDF** (browser-generated; own continuous number series).
- Owner can also cancel directly from the dashboard (e.g. after a phone call).
- Refunds are subtracted in the payments ledger and dashboard totals.

## 6b. Rescheduling (v1, Phase 4)

- Customer taps **Request new dates** (proposes dates) or owner initiates.
- Owner checks availability (same atomic capacity check) and moves the booking; old days released, new days confirmed in one batch.
- Price stays the same unless owner overrides; payments carry over.

## 7. Dashboard (admin)

- Summary cards: events this month, total booking value, received, pending balance, payments awaiting verification.
- Calendar of booked dates with assigned team.
- Bookings table: filter by booking status and payment status (unpaid / advance paid / partly paid / fully paid).
- Booking detail: days, add-ons, price override, payment history, balance, send payment link, WhatsApp reminder, receipts.
- Verification queue for submitted payments.
- Payments ledger: date, mode, booking, amount, UTR; **CSV export** (opens in Excel).
- Monthly revenue chart.
- Enquiries: new / contacted / converted.
- Cancellation requests queue; refunds (pending/refunded).
- Settings: studio details, payment methods + details, advance (percent or fixed, per-package override), refund policy tiers, hold hours per method, GSTIN, tax rate, prices-include-tax, receipt prefix, WhatsApp number.

## 8. Photo selection (Phase 6)

**Owner**
- One gallery per booking: a 6-digit PIN, a selection limit (a number or unlimited), a price per extra photo (0 = none), downloads on or off (default on).
- Upload a whole folder (pick or drag and drop). In the browser each photo becomes a preview (about 2048 px long edge, about 300 KB, studio-name watermark) and a thumbnail (about 400 px). Originals never leave the studio's computer. Three at a time, progress and time left, retries; a file already uploaded (same folder and name) is skipped, so picking the folder again resumes. A warning before the tab closes mid-upload.
- Share by email and a WhatsApp link, with the gallery link and PIN.
- See the selection; reopen the gallery; optionally set a print size and quantity on chosen photos.
- "Download selection kit": a Windows `.bat` and a CSV, made in the browser. Run in the originals folder it copies (never moves or deletes) every file whose name without extension matches a pick (so JPG and RAW both), keeping the folder path, into `Selected - <name> - <booking code>`, with size folders when sizes are set, and writes `missing.txt`. No network.
- "Copy filenames for Lightroom".
- A delivery link (for example Google Drive): the customer is emailed "Your photos are ready".
- "Work done, delete gallery" removes the previews after a confirmation. A storage meter (against 10 GB); above 90% new uploads are refused. A cancelled booking’s gallery is deleted after 7 days of daily reminders; no other gallery is deleted without the owner, who is reminded weekly from 30 days after delivery (DECISIONS #48, #49).

**Customer (no login)**
- Gallery link and PIN; wrong PINs are rate limited and lock; the session works for that gallery only.
- A grid that stays fast with 1,000 photos, a large view, a heart to pick, "73 of 100" or "73 selected", "show selected only", saved as they go.
- Over the limit the extra cost is shown live. Submit shows the picks and asks to confirm; the extra cost is added to the booking's balance and logged. After that it is read-only unless the owner reopens it.
- Downloads are the watermarked previews only: one at a time, or the selection as a ZIP built in the browser (parts of 200).

Serving and safeguards: DECISIONS.md #39.

## 8a. Legal pages

- **Privacy policy** and **terms** pages (Phase 5). The site collects names, phone numbers and emails, which falls under India's DPDP Act. Collect only what booking needs, state why, how long it's kept and who to contact. Owner provides or approves the final text (suggest they get it reviewed).
- Booking form has a consent checkbox linking to both pages.

## 9. Emails (Resend)

- Customer: booking received (with payment instructions), payment verified (with receipt link), payment rejected, new dates declined, balance reminder, gallery ready (P6).
- Owner: new booking, new payment submitted, new enquiry, cancellation/reschedule request, selection submitted (P6). Plus a badge count in the dashboard. Optional later: a free Telegram bot for instant owner alerts.

## Out of scope (v1)

Multi-studio/multi-tenant, customer accounts/login, print store, blog, native apps, WhatsApp Business API automation.
