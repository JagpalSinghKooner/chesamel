---
date: 2026-12-06
ticket: 543
cost: a few minutes checking the layout wasn't broken
followUp: none
---

## What happened

`node scripts/measure-live/shots.mjs --ours /` at 1440px drew the homepage's "How we add value" band with its text's first two lines twice and a strip of the top Pillar cards repeated under them, all at one height across the page (`scripts/measure-live/out/cmp/home_1440_ours_0.png`). It looked like a broken layout. The page itself is fine: `node scripts/measure-live/measure.mjs --ours --widths=1440 /` printed the heading at `x 912 y 350` and the text at `x 912 y 436`, the cards' grid `w 742` with 361px tiles, and `tests/pillar-text-x.spec.ts` passes. So the repeat is where two captured frames of our page were joined.

## Workaround

I read the band's boxes from `measure.mjs --ours` and the test instead of the screenshot, and said under the pull request's `## Screenshots` that the repeated lines are a join between frames. Before reading a layout fault from an `--ours` screenshot, look for a line repeated across the whole width at one height, and check the boxes with `measure.mjs`.
