---
date: 2026-12-02
ticket: 67
cost: a few minutes and a change to measure.mjs
followUp: none
---

## What happened

The ticket asks for "the width where it changes taken from live", but the measure-live scripts take widths only from `WIDTHS=…` in front of the command, which the runner refuses (as with `BASE=…`, #153). `MOTION=1 node scripts/measure-live/shots.mjs …` was refused the same way.

## Workaround

`measure.mjs` now takes `--widths=599,600,767,768,…` as a flag as well. Run at ten widths, it showed live's partner page size changes between 767px and 768px. `shots.mjs`, `colours.mjs` and `motion.mjs` still read `WIDTHS` (and `MOTION`) only from the environment.
