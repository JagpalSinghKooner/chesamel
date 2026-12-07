---
date: 2026-12-07
ticket: 579
cost: one refused call and a few minutes
followUp: none
---

## What happened

To see where the built page runs the Slider's inline script relative to the Carousel's, a plain `grep -o "<script type=\"module\"[^>]*>.\{0,60\}" dist/who-we-are/index.html` was refused ("This command requires approval"), though one plain `grep` per call is allowed. The `\{0,60\}` interval looks like a `${…}`-style brace to the runner's shape check.

## Workaround

Two `grep -o -b` calls with fixed strings (`type="module"` and `__fulldevCarouselApi`) gave byte offsets instead, showing the Slider's inline module script (offset 72909) comes straight after the Carousel's external one (72698).
