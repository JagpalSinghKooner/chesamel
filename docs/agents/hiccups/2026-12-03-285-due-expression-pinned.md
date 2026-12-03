---
date: 2026-12-03
ticket: 285
cost: A few minutes fitting the change around the pin
followUp: none
---

## What happened

`tests/site-agents-consolidation-hiccups-start.spec.ts` (#246, an existing test a ticket window may not change) pins the exact text `newHiccups(runHiccups(), await earlierCited())` in `consolidation-due.ts`. #285 changes what that count means (only hiccups added since the last run), so the new filter had to wrap the pinned expression rather than replace it.

## Workaround

The daily check counts `addedSince(newHiccups(runHiccups(), await earlierCited()), await hiccupFilesAddedSince(last))`, which keeps the pinned text; the new test pins the whole expression.
