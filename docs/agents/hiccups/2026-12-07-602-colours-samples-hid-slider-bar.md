---
date: 2026-12-07
ticket: 602
cost: a second build and screenshot round, about 5 minutes
followUp: none
---

## What happened

`node scripts/measure-live/colours.mjs /industries/finance/` lists at most three sample elements per colour. Live's Case Study slider bar (its `swiper-scrollbar-drag`, Indigo) sits under `fill 115,66,255 x6`, whose three samples are the "Let's Talk" button and the step slider's two columns, so the bar's colour didn't show at 1440, 768, 767 or 390px. I first kept our white bar, and only the side-by-side from `shots.mjs` and `compare.py` showed live's bar is Indigo.

## Workaround

Read the side-by-side before settling a colour the script lists no sample for, then rebuilt and re-shot. A `--all` flag (or a selector filter) on `colours.mjs` would show every element of one colour.
