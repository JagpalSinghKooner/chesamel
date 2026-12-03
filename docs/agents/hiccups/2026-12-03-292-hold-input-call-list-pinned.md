---
date: 2026-12-03
ticket: 292
cost: a second reader function instead of one change, a few minutes
followUp: none
---

## What happened

Marking which production check runs loaded their pages needs one jobs API call per run that could lift the hold. `tests/site-agents-production-hold.spec.ts` pins `readHoldInput()`'s exact list of GitHub calls, and existing tests may not change, so `readHoldInput()` couldn't read the jobs itself.

## Workaround

A new `readCheckedHoldInput()` in `.github/policy/hold.ts` wraps it and reads the jobs of `liftCandidates()` only; `readHold()` and `hold-run.ts` call it. `readHoldInput()` is unchanged, so a future caller of it alone would miss the superseded mark.
