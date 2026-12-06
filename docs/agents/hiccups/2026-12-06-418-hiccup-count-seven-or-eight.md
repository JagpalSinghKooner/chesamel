---
date: 2026-12-06
ticket: 418
cost: a few minutes reading all nine cited hiccups to decide which to mark
followUp: none
---

## What happened

#418's Settled decisions say "mark the 7 fix-round hiccups this ticket cites as fixed in #337", but of the nine hiccups it cites, eight are fix rounds that could not read the pull request's body (each asking for the body in the fix-mode context file, which #337 gave), and one (`2026-12-04-231-body-stale-after-main-merge.md`) is the rebase case this ticket builds. The count didn't match the list.

## Workaround

Followed the acceptance criterion ("The hiccups #337 settled are marked fixed"): marked all eight fix-round hiccups "Fixed in #337" and the rebase one "Fixed in #418", and named the mismatch in the pull request's handoff so the Project Manager can say if one of the eight should stay open.
