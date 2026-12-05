---
date: 2026-12-05
ticket: 392
cost: about 20 minutes and several refused commands
followUp: none
---

## What happened

The Design Brief from #391 left the slider controls' track extent, track and thumb thickness, gaps and counter breakpoint "Unverified", read from screenshots. `measure.mjs` lists only blocks, rows, text and images, and `colours.mjs` only a sample `y`, so none of the scripts in `scripts/measure-live/` prints the box of a small non-text element (a 1px track, a 4px thumb, a 46px button), or reads it at widths other than 1440 and 390 for `motion.mjs` (it has no `--widths`). Shell pipes (`| grep`, `| tail`, `> file`) were also refused as "multiple operations".

## Workaround

A scratch Playwright spec, not committed, read live's control boxes and computed styles with `page.goto('https://chesamel.com/who-we-are/')` at seven widths, and ours the same way; its output went to the run's tool log. A `--select=<css>` box dump in `measure.mjs` (and `--widths` in `motion.mjs`) would make this a Required-step command instead.
