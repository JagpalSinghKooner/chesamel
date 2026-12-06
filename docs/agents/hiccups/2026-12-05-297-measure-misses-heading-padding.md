---
date: 2026-12-05
ticket: 297
cost: about 20 minutes and four throwaway Playwright runs against live
followUp: none
---

## What happened

The ticket said live's text sits 30px under its heading, from `measure.mjs` printing "h2 y 0, p y 86". `measure.mjs` prints an element's top, size and margins but not its height or padding. Live's gap is really the h2's `padding-bottom`, `min(2vw, 40px)`: 28.8px at 1440px, 7.8px at 390px and 40px at 2560px, not a fixed 30px. The scripts couldn't show that, and the gap at 390px couldn't be worked out from their output at all.

## Workaround

Wrote a throwaway spec under `tests/` (never committed) that opened chesamel.com with absolute URLs and printed each h2's box, `padding-bottom`, `margin-bottom` and the next paragraph's top, at 390, 768, 1024, 1440, 1600, 1920 and 2560px. Putting `PROBE_PATHS=…` in front of `npx playwright test` was refused, as `BASE=…` is (#153), so the paths went into the file. Live has a hidden second copy of some headings ("Key industries"), so the probe also had to check which copy is visible.
