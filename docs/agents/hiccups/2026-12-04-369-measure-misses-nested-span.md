---
date: 2026-12-04
ticket: 369
cost: a few minutes and two extra measuring runs
followUp: none
---

## What happened

`node scripts/measure-live/measure.mjs --ours /insights/our-work/` reports the breadcrumb's current page as its `li` (Body rgb(60 70 77)), not the `span` inside it that carries the new colour, so the table read as if nothing had changed. Separately, `npm run check:toolkit` flagged a code comment that said "#369" as a hex colour.

## Workaround

Read the span's colour with `node scripts/measure-live/colours.mjs --ours /insights/our-work/` (it printed `text 20,31,38 on 255,255,255 18px w600` for `span.text-breadcrumb-current`), backed by the new `tests/breadcrumb-colours.spec.ts`. The comment says "ticket 369" instead.
