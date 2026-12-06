---
date: 2026-12-06
ticket: 484
cost: about 10 minutes writing and running a throwaway Playwright spec
followUp: none
---

## What happened

`measure.mjs` prints a row's border only for flex and grid rows (live's delivery tiles are `display: block` slides, so their border never showed) and no width or max-width for text, so neither the tiles' 1px border nor the heading's 620px width could be read from it. `BASE=…` or `BASE_URL=…` in front of `npx playwright test` is refused.

## Workaround

A throwaway spec, not committed, that loaded `https://chesamel.com/…` by absolute URL and ours by path in the same run, and logged each box's width, border, radius and fill. `colours.mjs` did list the border colour (`border 181,186,191@0.6 x3 <div.card.group>`).
