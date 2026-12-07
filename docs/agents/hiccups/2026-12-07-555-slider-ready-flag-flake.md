---
date: 2026-12-07
ticket: 555
cost: about 5 minutes and two repeat runs
followUp: a follow-up item in #555's pull request
---

## What happened

The new `tests/delivery-models-band-gaps.spec.ts` first waited, as `tests/delivery-tile-parity.spec.ts` does, for the delivery models Slider's `data-ready` (set on Fulldev's `carousel:init`). In `--repeat-each=5` runs it never came once in 30 at 900px and once in 6 at 1200px: the Slider had initialised (`data-selected-scroll-snap="0"`) but `data-ready` stayed unset, so the listener in `Slider.astro` seems to miss an init that fires first. `tests/delivery-tile-parity.spec.ts` waits the same way, so it can flake too.

## Workaround

The new test doesn't wait for `data-ready`, since the gaps are CSS alone; 30 of 30 passed after. The race itself is left for a follow-up.
