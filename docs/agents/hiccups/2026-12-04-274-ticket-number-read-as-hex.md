---
date: 2026-12-04
ticket: 274
cost: one failed `npm run check:toolkit` run and a round of comment edits, a few minutes
followUp: none
---

## What happened

`npm run check:toolkit` failed four times with `hex:` on code comments that named the ticket as `(#274)`: its hardcoded-colour rule reads `#274` as a three-digit hex colour. A ticket number made of digits 0 to 9 with 3, 4, 6 or 8 digits will always trip it. Also, `sed -i` to fix the four lines at once was refused, so each needed its own edit.

## Workaround

Wrote "(ticket 274)" in the comments instead, as other Components already do (`global.css`'s "Ticket 229", "Ticket 358").
