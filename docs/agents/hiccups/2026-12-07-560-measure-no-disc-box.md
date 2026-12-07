---
date: 2026-12-07
ticket: 560
cost: about 5 minutes working the disc's top out from its icon
followUp: none
---

## What happened

`measure.mjs` prints boxes only for text, images and SVGs, so it never printed the "Join us" disc's own box. It printed the disc's width as the first child of the band's flex row (114 at 390px, 164 at 768px), and the box of the "+" inside it (`svg 296,230 36x36` at 390px, `92,240 56x56` at 768px). Nothing printed the disc's top, so it had to be worked out from the "+" box, taking the "+" as centred in the disc (top 191 at 390px, 186 from 768px). As on #555 (`2026-12-07-555-measure-no-wrapper-margins.md`), the script can't see a box that holds no text.

## Workaround

Our build was measured with `--ours` and the "+" boxes compared: they match live's at y 230 below 768px and y 240 from 768px. The side-by-side screenshots (`shots.mjs`, `compare.py` at 390, 768 and 1440px on `/careers/`) show the disc in the same place, with the "+" centred in it on both sites.
