---
date: 2026-12-06
ticket: 447
cost: one CI re-run on #473, about 10 minutes
followUp: none
---

## What happened

On #473 (workflow files and one new test only, no `src/` change), `Test shard 2 of 3` failed on `tests/interactions-parity.spec.ts:105`: expected a 30px gap under a heading, got 31px (CI run 47585615592, attempt 1, 6 Dec 00:08 UTC). `src/` and `tests/` were identical to `main`'s at the time.

## Workaround

The review gate's automatic re-run of a red first attempt passed. chesamel-bot can't re-run a job itself (`gh run rerun` answered "Resource not accessible by integration").
