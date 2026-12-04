---
date: 2026-12-04
ticket: 340
cost: one extra check run
followUp: none
---

## What happened

A comment in `src/components/atoms/Chip.astro` naming the ticket as "(#340)" failed `npm run check:toolkit`, which printed `src/components/atoms/Chip.astro:9: hex: // width; ... as live's (#340): medium (500),` and `1 Toolkit rule violation(s)`. The hex rule reads `#340` as a three-digit colour, even inside a comment.

## Workaround

Name the ticket as "ticket 340" in source comments, as `InsightHero.astro` already does ("ticket 229").
