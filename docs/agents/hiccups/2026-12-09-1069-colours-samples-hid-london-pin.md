---
date: 2026-12-09
ticket: 1069
cost: a few minutes reading the output and its samples
followUp: none
---

## What happened

`node scripts/measure-live/colours.mjs /contact/` lists at most three sample elements per colour. Live's `svg-fill 115,66,255 x6` showed only the hero's social icons (y593 at 1440), so the London Office band's map pin, the one element this ticket is about, had no sample line, and the output alone couldn't say what colour it is. The same gap as `2026-12-07-602-colours-samples-hid-slider-bar.md`.

## Workaround

Read the colour from the side-by-side (`shots.mjs /contact/`, `shots.mjs --ours /contact/`, `compare.py contact_1440 ours` and `contact_390`), where live's pin is plainly Indigo, and checked ours with `colours.mjs --ours /contact/`, which printed `svg-stroke 115,66,255` with `<svg.lucide.lucide-map-pin> "" y1203` as a sample. A `--all` flag or a selector filter on `colours.mjs` would show every element of one colour.
