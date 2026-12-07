---
date: 2026-12-07
ticket: 677
cost: two edits, a few minutes
followUp: none
---

## What happened

The ticket settled that the existing tests pass unchanged. Two of them read `dispatch.ts`'s source text, not its behaviour: `tests/site-agents-production.spec.ts` wants `const ready` inside `fill` after `await productionRed()`, and `tests/site-agents-coordinator-watch.spec.ts` wants `pausedIssue()` called inside `fill`. A first version that read the pause from the one open-issue listing, and named its tickets otherwise, would have failed both, though it behaved the same.

## Workaround

Kept the `pausedIssue()` call (one cheap call, and it spares the full listing while paused) and kept a `ready` variable, filtered from the one listing. Found by reading every test that names `dispatch.ts` before running them.
