---
date: 2026-12-04
ticket: 342
cost: one failed `npm run check:toolkit` run and a round of comment edits
followUp: none
---

## What happened

Comments citing the ticket as `#342` in `layout.ts`, `SidebarColumns.astro`, `InsightHero.astro` and `InsightPage.astro` were each flagged by `npm run check:toolkit` as a hex colour (`hex: // … #342 …`), the same trap as `2026-12-03-231-ticket-number-read-as-hex.md`.

## Workaround

Wrote "ticket 342" in the comments, as the existing code does ("ticket 229").
