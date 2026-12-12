---
date: 2026-12-12
ticket: 1240
cost: one red local run while rebasing pull request #1322
followUp: none
---

## What happened

`tests/site-agents-canary-scripts.spec.ts:107` ("on the usage limit it records nothing and passes a canary wait on, with no comment") failed at about 07:00 UTC. Its fake summary says the limit `resets 11pm (UTC)`, and at that time 11pm is more than 345 minutes away, so `canary-record.ts` gives up waiting and records a failure. The test hard-codes a wall-clock reset time, so it passes or fails depending on the hour it runs. This branch doesn't change any file it reads: `git diff --stat origin/main -- .github/agents/canary-record.ts .github/agents/usage-limit.ts .github/agents/canary-rules.ts tests/site-agents-canary-scripts.spec.ts` printed nothing.

## Workaround

None: left as it is on `main`. Every other spec in the run passed (265 of 266).
