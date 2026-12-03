---
date: 2026-12-02
ticket: 69
cost: about 15 minutes and four probe runs
followUp: none
---

## What happened

No `scripts/measure-live/` script could pick an option from live's Careers "Sorting" dropdown: `motion.mjs --click='li.dropdown-item'` found 0 elements, since the options are `visibility: hidden` until the control is clicked, and a click on the control alone doesn't show what choosing an option does (live goes to `/careers/?sort=old` and reorders the cards). `measure.mjs` also lists no `<span>`, so the control's own box, border and padding weren't in its output.

## Workaround

A throwaway Playwright spec and config under `.site-agent/` (never committed), run with `npx playwright test --config=…`, opened the control, clicked each option, read the address and card order, and loaded each `?sort=` address directly. A `--click` chain on `motion.mjs` (open, then pick) would cover this next time.
