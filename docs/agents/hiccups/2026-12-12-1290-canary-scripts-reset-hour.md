---
date: 2026-12-12
ticket: 1290
cost: one failed local run of the touched specs; CI on any pull request running the spec would be red before 17:15 UTC
followUp: Fixed in #1290
---

## What happened

`tests/site-agents-canary-scripts.spec.ts`'s "on the usage limit it records nothing and passes a canary wait on" (from #1289) failed in the morning: its fixed `resets 11pm (UTC)` was more than 345 minutes away, so `limitPlan()` escalated and `canary-record.ts` recorded a failure instead of waiting. It passes only after 17:15 UTC.

## Workaround

The test now uses a reset 2 hours after the current UTC hour, so it is always within the wait.
