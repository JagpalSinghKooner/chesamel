---
date: 2026-12-06
ticket: 438
cost: a one-off pixel-sampling spec (no measuring script reads a rendered backdrop under a see-through box), and a follow-up the ticket didn't foresee
followUp: a `decide` follow-up in #438's pull request
---

## What happened

The ticket expected one contrast ratio for live's white glyph (about 1.3:1 over a white backdrop). The icon boxes are Indigo at 20%, so the photo shows through and the ratio changes from box to box: 1.36:1 over the photo's light backdrop, 10:1 and more over a dark jumper. `colours.mjs` gives only computed colours (`fill 115,66,255@0.2`, `svg-fill 255,255,255`), not the backdrop as rendered. Measuring ours the same way showed our kept Indigo glyph is also under 3:1 over a dark backdrop (1.64:1 at worst).

## Workaround

Wrote `tests/team-icon-contrast-live.spec.ts` (skipped on CI, run by hand) that screenshots each box and samples its pixels. Applied the ticket's rule with the lowest ratio (live under 3:1, so ours kept) and opened a `decide` follow-up for our own glyph's contrast.
