---
date: 2026-12-12
ticket: 1358
cost: The fill held the whole queue after #1348's merge although both canaries had passed; no ticket could start, so this one was raised by hand
followUp: Fixed in this ticket's pull request (each canary's check runs are asked for by name)
---

## What happened

Unverified (from the ticket, #1358, written by the Project Manager): after #1348 merged (bb9f5bd), both canaries passed by 10:12 UTC and `canary-watch` sent `freed` at 10:13, yet the fill at 10:16 still said "Held: … waits for `Canary (developer)` and `Canary (reviewer)`". bb9f5bd had 535 check runs by 10:23.

The cause, checked in the code: `readCanaryState()` in `.github/agents/canary-hold.ts` read `/commits/<sha>/check-runs?filter=all&per_page=100`, one page with no name filter. GitHub lists check runs newest first, so once main's head collects more than 100 other check runs after the canaries, they fall off that page and the hold never lifts. The new test in `tests/site-agents-canary-hold.spec.ts` (500 other check runs listed ahead) failed on the old code with `Expected: "passed"`, `Received: "pending"`.

## Fixed

`readCanaryState()` now asks for each canary by name (`canaryChecksPath()`: `?check_name=Canary%20(<role>)&filter=all&per_page=100`), one call per canary per commit read. `canary-watch.ts` reads through the same function, so it is fixed too.
