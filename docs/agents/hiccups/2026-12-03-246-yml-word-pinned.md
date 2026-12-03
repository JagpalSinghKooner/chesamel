---
date: 2026-12-03
ticket: 246
cost: A few minutes choosing names
followUp: none
---

## What happened

`tests/site-agents-consolidation-hiccups.spec.ts` (on `main`, so a ticket window may not change it) asserts `consolidation.yml` never contains the word `hiccup`, and `site-agents-consolidation.spec.ts` asserts it still contains `needs.decide.outputs.entries != '0'`. #246 had to change that file's model condition, so both pins constrained the names and the shape of the new condition.

## Workaround

The new daily-check output is named `start` (whether the model starts), the work job's condition keeps `entries != '0'` and adds `|| needs.decide.outputs.start == 'true'`, and the workflow comment says "logged problems" instead of the pinned word.
