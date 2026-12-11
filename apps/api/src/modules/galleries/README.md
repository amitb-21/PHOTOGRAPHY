# galleries

Photo selection for a booking (SPEC.md §8, DECISIONS.md #38–#46).

- `repository.ts` reads and writes `galleries` (one live gallery per booking, enforced by a partial unique index).
- `service.ts` holds the rules; `compose.ts` wires it to the environment.
- The PIN is kept encrypted with `GALLERY_SECRET` so the owner can send it again. Changing the PIN raises
  `pin_version`, which ends customer sessions made with the old one.
- The extra-photo money rules are pure functions in `packages/booking-core/src/gallery.ts`.
