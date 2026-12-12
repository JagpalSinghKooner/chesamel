---
date: 2026-12-12
ticket: 1287
cost: one Harness Developer run (82 turns) that ended with no pull request, and a restart by the Project Manager
followUp: none
---

## What happened

The first build run on #1287 (https://github.com/JagpalSinghKooner/chesamel/actions/runs/48602913105) ended its turn while "the full run of the engine specs is still going", so the headless run stopped before it committed anything (its final message, quoted in the ticket's comment of 10 Dec 2026).

## Workaround

This run ran every `tests/site-agents-*` and `tests/policy-*` spec in the foreground through `node scripts/keep-log.mjs engine npx playwright test site-agents- policy- --reporter=dot` (3,802 passed, 5 skipped in 2.9 minutes), well inside the 10-minute Bash cap, so nothing went to the background.
