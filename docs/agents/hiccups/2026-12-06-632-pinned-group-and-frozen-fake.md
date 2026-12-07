---
date: 2026-12-06
ticket: 632
cost: one red test run, a few minutes
followUp: none
---

## What happened

Two existing tests broke on the pause switch and the `watch` group, though neither behaviour they check changed: `tests/site-agents-coordinator.spec.ts` pins the Coordinator's concurrency group as the literal `coordinator-${{ inputs.ticket }}`, and `tests/site-agents-dispatcher-restart.spec.ts`'s fake GitHub answers 404 to any call it doesn't list, so the restart's new read of open `paused` issues failed the run.

## Workaround

Changed the pinned group to the new expression and taught the fake to answer the `paused` listing with no issues. Both are changes to existing tests, so this pull request waits for the Project Manager anyway (it is a gate change).
