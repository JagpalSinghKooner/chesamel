---
date: 2026-12-01
ticket: 81
cost: a new script in the pull request
followUp: none
---

## What happened

Decision 41 has the Designer run `scripts/measure-live/` and put interaction timings in its Design Brief, but no script there measured transitions, animations or hover states, and the Designer has no web fetch.

## Workaround

Added `scripts/measure-live/motion.mjs`: every transition and animation with its timings, and what each link or button changes on hover. It runs on live or ours (`BASE`), like the other scripts.
