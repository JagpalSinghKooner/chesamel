---
date: 2026-12-12
ticket: 1290
cost: one failed local run of the touched specs; CI on any pull request running the spec would be red before 17:15 UTC
followUp: Fixed in #1240's fix round (pull request #1322)
---

## What happened

`tests/site-agents-canary-scripts.spec.ts`'s "on the usage limit it records nothing and passes a canary wait on" (from #1289) failed in the morning: its fixed `resets 11pm (UTC)` was more than 345 minutes away, so `limitPlan()` escalated and `canary-record.ts` recorded a failure instead of waiting. It passes only after 17:15 UTC.

## Workaround

This branch made the test use a reset 2 hours after the current UTC hour, so it is always within the wait. `main` then landed the same fix from #1240 (`docs/agents/hiccups/2026-12-12-1240-canary-usage-limit-test-depends-on-the-clock.md`), and merging `main` into this branch kept `main`'s copy, so this pull request no longer changes the test.
