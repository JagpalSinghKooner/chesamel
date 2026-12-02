---
date: 2026-12-02
ticket: 85
cost: working out from the register which rows the ticket closes, and a risk of missing one
followUp: none
---

## What happened

#85 says "every Settled decision on the parent #65 applies here unchanged" and checks "each register row listed under 'Register rows this closes'", but the run's context file holds only #85 and its comments, not #65's body. The rows had to be taken from `docs/changes-from-live.md` ("Back to live: #65") and the Design Brief.

## Workaround

Built every row the Brief measured; the pull request lists which "Back to live: #65" rows it closes and which it leaves. A child ticket could copy its parent's Settled decisions and row list into its own body, or the context file could include the parent's body.
