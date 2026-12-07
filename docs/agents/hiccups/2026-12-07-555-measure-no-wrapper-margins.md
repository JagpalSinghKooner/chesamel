---
date: 2026-12-07
ticket: 555
cost: about 10 minutes writing and running a throwaway Playwright spec
followUp: none
---

## What happened

The ticket's live gaps (66px, 49px, 33px and 32px above the tiles) came from four widths only, and `measure.mjs` prints no margin for a block or a non-text wrapper, so it couldn't say what rule live's gaps follow. Live's band gap is the band's own `margin-bottom` and the tiles' gap the slider's `margin-top` (`section.default-color-slider`), both growing with the window between 768px and 1248px, which four widths can't show. As on #484 (`2026-12-06-484-measure-no-borders-or-widths.md`), only a throwaway spec could read them.

## Workaround

A throwaway spec, not committed, that loaded `https://chesamel.com/services/marketing-engine/` by absolute URL at 13 widths from 390px to 1600px and logged each box's top, bottom, margins and padding from the slide up to the band. Two linear points (900px and 1200px) then fixed each rule, checked at the other widths.
