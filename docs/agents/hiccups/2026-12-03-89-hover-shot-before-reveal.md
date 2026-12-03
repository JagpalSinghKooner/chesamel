---
date: 2026-12-03
ticket: 89
cost: a few minutes
followUp: none
---

## What happened

`motion.mjs --ours --select=… --shots` saved the first delivery tile's "at rest" screenshot as a blank grey square at both widths, while the hovered one and the other tiles' rest shots were right. The Section was still fading in (`Base.astro`'s reveal on scroll) when the first rest shot was taken; hovering ran after it had shown.

## Workaround

Read the second tile's rest shot instead. `motion.mjs` could wait for `[data-reveal]` Sections to finish before its first shot. Also: shell loops, `${…}` variables and `WIDTHS=` in front of a command are refused, so the ten `compare.py` runs were chained with `&&`.
