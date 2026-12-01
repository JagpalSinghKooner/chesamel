---
date: 2026-12-01
ticket: 151
cost: one rework of the card, about 10 minutes
followUp: none; for the Designer: check a Brief's markup against `npm run check:toolkit`'s rules
---

## What happened

The Design Brief from #150 put an inline `<svg>` in `CareerCard.astro`, but `npm run check:toolkit` allows an inline `<svg>` only in `Icon.astro` and `BrandmarkRings.astro` (ADR-0005). A `#151` in a code comment also tripped the hex-colour rule, since `151` reads as a three-digit hex colour.

## Workaround

Saved live's dots as `src/design-system/icons/card-dots.svg` (one path, no ids), listed it as a new `patternIcons` group in `icons.ts` (left out of the style guide's icon grid), and drew it with `<Icon name="card-dots">`. Comments in `src/` name the ticket as "ticket 151".
