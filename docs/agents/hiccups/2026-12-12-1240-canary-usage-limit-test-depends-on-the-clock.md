---
date: 2026-12-12
ticket: 1240
cost: one red local run while rebasing pull request #1322, then a red `Build and test` on 242b225 and a fix round
followUp: Fixed in #1240's fix round (pull request #1322)
---

## What happened

`tests/site-agents-canary-scripts.spec.ts:107` ("on the usage limit it records nothing and passes a canary wait on, with no comment") failed at about 07:00 UTC. Its fake summary says the limit `resets 11pm (UTC)`, and at that time 11pm is more than 345 minutes away, so `canary-record.ts` gives up waiting and records a failure. The test hard-codes a wall-clock reset time, so it passes or fails depending on the hour it runs. This branch doesn't change any file it reads: `git diff --stat origin/main -- .github/agents/canary-record.ts .github/agents/usage-limit.ts .github/agents/canary-rules.ts tests/site-agents-canary-scripts.spec.ts` printed nothing.

The rebase left it as it was on `main`, so CI's `Build and test` went red on 242b225 for the same test (shard 1 of 3).

## Workaround

The fix round makes the test's reset two hours ahead of the current UTC hour, so it is always under the 345-minute cap (`resetTime()` in `.github/agents/usage-limit.ts` reads a time alone as its next occurrence, so a reset past midnight rolls to the next day). Every other assertion is unchanged.
