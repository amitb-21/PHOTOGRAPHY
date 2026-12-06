# DECISIONS

## Locked

| Area | Decision | Why |
|---|---|---|
| Product | One studio (not a platform for many photographers) | Client is a single studio covering weddings and other events |
| Stack | Astro (static) + React islands + Hono on Workers + D1 + R2, TypeScript | Free hosting; static pages avoid the 10 ms CPU limit |
| Not Next.js | Rejected | Server rendering would need Workers Paid ($5/month ≈ ₹5,400/year) |
| Not Vercel free | Rejected | Hobby plan is non-commercial only |
| Not Supabase free | Rejected for primary DB | Pauses after 1 week inactivity; 1 GB file storage |
| Hosting cost | ~₹730/year (domain) on free plans | |
| Images | Resized/converted/watermarked in the browser | No paid image service, no server CPU |
| Receipts | PDF generated in the browser | Keeps work off Workers CPU |
| Payments v1 | Manual UPI, bank transfer, cash; each toggled by owner; owner verifies via UTR | ₹0 fees |
| Payments later | Razorpay as plug-in (2% + GST = 2.36% per online payment) | Optional |
| Advance | Owner sets percent (default 25%) or fixed amount; optional per-package override | |
| Price changes | No grace period: customer always confirms current price; negotiation by phone + owner override | |
| Cancellation | Customers request online; owner approves/declines; days released on cancel | |
| Refund policy | Tiers of days-before-event → % refunded, fully set by owner; snapshotted per booking | |
| Rescheduling | In v1 (Phase 4), owner approves, atomic date swap | |
| Auth | Admin logs in for all changes; customers never log in | |
| Abuse protection | DDoS + Bot Fight Mode, 1 WAF rate rule, Workers Rate Limiting binding, Turnstile, max active holds per phone/IP | Public API must survive floods and fake holds |
| Holds | Per-method hold hours (default UPI 24 h, bank 48 h), hourly cron releases | New-beneficiary limits slow bank transfers |
| Capacity | Teams grouped into tiers; packages map to a tier; per-date capacity = teams − bookings − blocks | Studio can cover multiple events per day at different price levels |
| Multi-day | One booking holds several event days | Indian weddings span days |
| GST | Setting: no GSTIN → receipt; GSTIN → tax invoice | Studio's GST status unknown |
| Prices | Shown on site | Owner's choice |
| Content updates | Admin save triggers Pages rebuild (~1–2 min); live data via API | |
| Palette | D — Midnight and champagne (see DESIGN.md) | Premium, distinctive, makes warm wedding photos pop |
| Lightbox bg | Neutral #0A0A0B | No navy tint on photos |
| Fonts | Cormorant Garamond + Manrope (+ Caveat for print captions) | |
| Motion | GSAP + ScrollTrigger + Lenis; 3–4 signature moments | Free incl. commercial |
| Runtime versions | Node 22.23.4 (`.nvmrc`), Astro 7.4.14 pinned, gsap 3.15.1, lenis 1.3.30 | Astro 7 requires Node >= 22.23.4; Cloudflare Pages build needs `NODE_VERSION=22.23.4` too |
| Arc carousel | Loops (wraps) on desktop; flat scroll-snap on phones | Both sides of the arc always filled |
| Photo selection | Phase 6, previews only (~300 KB each), auto-delete | Fits R2 free 10 GB |
| Ownership | Domain, Cloudflare, Resend, bank/UPI, Razorpay in studio owner's name | |

## Resolved after Claude Code's first review (2026-12-06)

| Topic | Decision |
|---|---|
| Phase 0 vs later phases | Phase 0 = demo versions of all effects; production versions ship in the phase listed in DESIGN.md |
| Phase 0 defaults | Use the defaults in the Open table unless the user gives real photos/name |
| Phase 0 location | `apps/web` in a minimal pnpm workspace; Phase 1 adds `apps/api`, `packages/shared` |
| Booking status | `status_before_cancel_request` column added; `completed` set by daily cron the day after the last event day, or manually |
| Balance payments | Don't change booking status; appear in verification queue only |
| Payment status | Uses net paid = verified payments − refunded refunds |
| Cancel from pending_payment | Allowed; cancelled immediately, no refund |
| Expired holds | Never count toward capacity, even before the cron runs |
| Atomic booking insert | D1 batch with guard-table CHECK that errors → full rollback (DATA_MODEL.md) |
| Same date, several events | One slot per distinct date per booking; events on the same date share the team |
| Booking page route | `/booking/?c=<code>` (static page, client fetch) |
| Admin routing | Single SPA shell + `_redirects` fallback |
| Build-time data | Public API endpoints; deploy API before site |
| Rebuild debounce | Immediate if > 2 min since last; else `rebuild_pending` + 5-min cron |
| Uploads | Through Worker R2 binding (streamed); no signed URLs/SigV4/CORS |
| Receipt/refund numbering | Financial-year series `PREFIX/YY-YY/NNNN`, ≤ 16 chars; `refund_prefix` added |
| Payment amount | Fixed by server to amount due; owner can record any amount |
| Price override | `advance_due` recomputed from booking's advance snapshot; owner may edit |
| Hours | Per event day |
| per_day add-ons | Count distinct event dates |
| Travel | Owner-defined zones replace per_km |
| Booking window | `min_lead_days` (7) and `max_horizon_months` (18), owner-set |
| Admin recovery | Email reset link + break-glass script |
| Backups | D1 Time Travel (7 days) + weekly `wrangler d1 export`; RUNBOOK.md in Phase 5 |
| Owner notifications | Email + dashboard badge; Telegram bot optional later |
| Legal | Privacy policy + terms pages and consent checkbox (Phase 5) |
| Accounts | Owner's accounts from Phase 1 start, developer invited; Phase 0 needs none |

## Motion decisions after the Phase 0 polish pass (2026-12-06)

Skill advice (web-animation-design, make-interfaces-feel-better, emil-design-engineering) conflicted with the docs in five places. Owner decisions:

| # | Topic | Decision |
|---|---|---|
| 1 | Keyboard | Carousel and lightbox keep animating on arrow keys / Esc, but key-triggered transitions are capped at about 0.25 s. Pointer, button and drag timing is unchanged |
| 2 | Signature moments over 300 ms | Kept (marketing exception). The intro runs once per session and is always skippable |
| 3 | Borders | Kept: `--line` borders on cards and panels, per DESIGN.md |
| 4 | `!important` in reduced-motion CSS | Kept as a safety net; JS also skips the motion |
| 5 | Card hinge easing | Booking-card flip keeps ease-in on its first half (a physical hinge) |
| 6 | Intro flash | Exactly one flash, never brighter than 30% white opacity, and the flash layer is not created at all under `prefers-reduced-motion`. Covered by Playwright (`smoke.spec.ts`, `reduced.spec.ts`) |

## Open (ask the user before building the affected part)

| # | Question | Default if unanswered | Blocks |
|---|---|---|---|
| 1 | Phase 0 photos: placeholder artwork or studio's real photos (10–15, ~1600 px)? | Placeholder artwork, swap later | Phase 0 |
| 2 | Arc carousel: CSS 3D or Three.js? | CSS 3D | Phase 0, 2 |
| 3 | Studio name, logo, domain | Placeholder name (Phase 0); real ones needed for Phase 1 | Phase 0, 1 |
| 4 | Is the studio GST-registered? | Receipt mode | Phase 3 (setting only) |
| 5 | Advance values, hold hours, refund tiers (owner sets in settings) | 25%; UPI 24 h, bank 48 h; >60d 100%, 30–60d 50%, <30d 0% | Phase 3 |
| 6 | UPI ID and bank account (business account preferred) | — | Phase 3 |
| 7 | Initial categories, packages, add-ons, prices, teams per tier | — | Phase 2 content |
| 8 | Admin auth: password + session (default) or Cloudflare Access in front of /admin? | Password + session. **Plan:** keep `DEFAULT_ITERATIONS` = 100,000 (workerd maximum), minimum password length 16 (passphrases fine). Local timing is not a valid CPU measure (laptop wall time: 10k ≈ 21–29 ms, 100k ≈ 205 ms). Measure on the **deployed** Worker (`wrangler tail`). If 100k exceeds the 10 ms CPU limit: either lower the count (acceptable with the 16-character rule, the 5/min rate limit and the 10-failure lockout) or switch admin auth to Cloudflare Access. Iterations are stored per user, so lowering needs no migration. Decide on the deployed numbers. | Phase 1 (decide after first deploy) |
| 9 | Post-launch changes: free for a period or paid? | — | Business, not code |
| 10 | Exact tax-invoice fields and number format (confirm with studio's accountant) | FY series `PREFIX/YY-YY/NNNN` | Phase 3 |
| 11 | Travel zones and prices | Within city ₹0; up to 50 km; outstation quoted | Phase 2 |
| 12 | Booking window | 7 days lead, 18 months ahead | Phase 2 |

## Risks

| Risk | Mitigation |
|---|---|
| A handler exceeds 10 ms CPU (e.g. PBKDF2, large CSV) | Measure early; keep work in browser; paginate exports; Workers Paid as fallback |
| D1 free daily read/write limits | Indexes; avoid full scans; cache build-time reads |
| R2 over 10 GB | Auto-delete galleries; previews only; monitor usage |
| Fake payment screenshots | Verify UTR in bank statement; never auto-verify manual methods |
| Slow owner verification blocks slots | Hold expiry + owner notifications for pending payments |
| Motion hurts performance on cheap phones | Phone variants, reduced motion, Lighthouse checks per phase |
| Resend 100/day cap | Fine for one studio; monitor |
| Attacker exhausts Workers 100k/day quota | WAF rule blocks at edge first; static site stays up; WhatsApp fallback on booking pages |
| Fake bookings hold all slots | Max active holds per phone/IP, Turnstile, short holds, owner manual release |
