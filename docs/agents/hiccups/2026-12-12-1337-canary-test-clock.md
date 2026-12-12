---
date: 2026-12-12
ticket: 1337
cost: The full suite red on main after #1324 and #1278, a needs-info stop and a round trip to the Project Manager
followUp: none
---

## What happened

#1324's test "on the usage limit it records nothing and passes a canary wait on" gave `canary-record.ts` a fixed `resets 11pm (UTC)`, which the script reads against the real clock, so the test passed only between about 17:15 and 23:00 UTC. The pull request ran it inside that window and the full suite on main ran it outside.

## Workaround

The test now builds the reset two whole hours ahead of the real clock in UTC, always under `usage-limit.ts`'s 345 minutes, as the Project Manager chose (B). A test that feeds a reset time to the usage-limit rules should build it from the clock, or pass a fixed now.
