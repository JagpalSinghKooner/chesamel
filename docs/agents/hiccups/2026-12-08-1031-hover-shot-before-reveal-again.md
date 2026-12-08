---
date: 2026-12-08
ticket: 1031
cost: a few minutes
followUp: none
---

## What happened

`node scripts/measure-live/motion.mjs --ours "--select=[aria-labelledby=holding-back] article" --shots /` saved the first homepage step card's "at rest" shot (`home-hover-1_1440_0.png`) as a blank grey square, while its hovered shot was right. The band was still fading in (`Base.astro`'s reveal on scroll) when the rest shot was taken. The same happened to #89 (`2026-12-03-89-hover-shot-before-reveal.md`), so it repeats.

## Workaround

Used the full-page `shots.mjs --ours /` and `compare.py` side by sides for the rest state, and the hover shot for the hovered state. `motion.mjs` could wait for `[data-reveal]` Sections to finish before its first rest shot.
