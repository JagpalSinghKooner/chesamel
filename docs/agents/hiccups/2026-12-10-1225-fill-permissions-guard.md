---
date: 2026-12-10
ticket: 1225
cost: one failed test in the engine run and an edit to an existing test
followUp: none
---

## What happened

The fill job in `dispatcher.yml` now reads an in-flight ticket's pull request and its head checks, so it needs `pull-requests: read` and `checks: read`. `tests/site-agents-dispatcher-restart.spec.ts` (#233) pinned that the fill job names no `pull-requests:` permission at all, as a "nothing else changed" guard, so it failed although the fill still can't change a pull request.

## Workaround

Narrowed that one assertion to `pull-requests: write`, which keeps #233's intent (only the event job changes a pull request's labels).
