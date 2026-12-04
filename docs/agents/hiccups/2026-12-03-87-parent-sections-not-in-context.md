---
date: 2026-12-03
ticket: 87
cost: working out from the register and the Brief what #66's "What to build" and "Register rows this closes" hold, and a risk of missing one
followUp: none
---

## What happened

#87, like #85 before it (`2026-12-02-85-parent-sections-not-in-context.md`), builds "everything in #66's What to build" and checks "each register row listed under 'Register rows this closes'", but the run's context file holds only #87 and its comments, not #66's body. The rows had to be taken from `docs/changes-from-live.md` (the rows naming #66) and the Design Brief.

## Workaround

Built every row naming #66 except the search panel's click outside, which live's behaviour wasn't measured for (a follow-up item). The second time this has happened: a child ticket could copy its parent's Settled decisions and row list into its own body, or the context file could include the parent's body.
