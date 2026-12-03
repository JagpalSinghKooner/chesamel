---
date: 2026-12-03
ticket: 89
cost: about ten minutes
followUp: none
---

## What happened

The ticket says to build "everything in #70's What to build" and that "every Settled decision on the parent #70 applies", but the run's context holds only #89's body and comments, not #70's. The Designer's Brief on #88 flagged the same ("#70's own What to build isn't in this run's context").

## Workaround

Took the scope from the six register rows marked "Back to live: #70" in `docs/changes-from-live.md` (lines 142, 143, 156, 157, 168, 181 on `main`), which the Brief also used, and the ADR-0008 rules. A parent's Settled decisions copied into each child, or the context step including the parent's body, would remove the guess.
