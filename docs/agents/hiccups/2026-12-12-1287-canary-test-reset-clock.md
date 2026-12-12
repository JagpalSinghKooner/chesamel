---
date: 2026-12-12
ticket: 1287
cost: one fix round of pull request #1335, red for a test its change didn't touch
followUp: "Fixed in #1322 (commit 00cf9d1 on main)"
---

## What happened

`tests/site-agents-canary-scripts.spec.ts`'s "on the usage limit it records nothing" test (from #1289) gave the limit a fixed reset, `resets 11pm (UTC)`. `resetTime()` in `.github/agents/usage-limit.ts` reads a time alone as its next occurrence after the script's own clock, and a reset over 345 minutes away escalates as a failure. So the test failed whenever CI ran before 17:15 UTC or after 23:00 UTC: pull request #1335's `Build and test` (run 48945243685, shard 1) posted a `Canary (developer)` failure titled "The usage limit" in place of the wait.

## Workaround

The test now names a reset two hours after the run's own UTC hour, always inside the 345-minute wait. #1287's pull request made that change first; `main` made the same one in #1322 (commit 00cf9d1), and the merge of `main` kept `main`'s copy.
