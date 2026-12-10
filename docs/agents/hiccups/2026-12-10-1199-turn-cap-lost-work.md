---
date: 2026-12-10
ticket: 1199
cost: one whole 30-minute build run (343 turns) whose finished work was lost
followUp: "#1247, #1248, #1249"
---

## What happened

The Harness Developer built all of #1199 and passed every check (`npm run check`, 3,486 tests), but the run took 343 turns against the 300-turn cap (`num_turns: 343`, `maxTurns: 300`). claude-code-action ended the work job as failed, so the push job never ran and the commit `953a923` was lost with the runner.

## Workaround

#1199 was split into three tickets, #1247 to #1249, each one part, so each fits under the cap. A ticket that moves several records or callers at once is split before it starts.
