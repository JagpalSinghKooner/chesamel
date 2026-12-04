---
date: 2026-12-04
ticket: 289
cost: one extra toolkit run, a minute
followUp: none
---

## What happened

`npm run check:toolkit` failed with 6 "hex" violations: comments in `BrandmarkRings.astro` and `TeamCard.astro`, and `use` texts in `src/design-system/colours.ts`, naming the ticket as `#289`, which the check reads as a hex colour. The same as #340 and #342.

## Workaround

Wrote "ticket 289" in those files instead, as `global.css` already does for "Ticket 229".
