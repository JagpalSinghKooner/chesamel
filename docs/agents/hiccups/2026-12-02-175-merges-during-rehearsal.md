---
date: 2026-12-02
ticket: 175
cost: one extra production-red issue (#212) and three windows coordinating by message
followUp: none
---

## What happened

During the rollback rehearsal, closing #210 (to show the hold lifting) let #209's auto-merge fire at once onto a `main` that still carried #206's deliberate break, so #209's production check failed too and opened #212. Auto-merge doesn't wait for anything else, and the Project Manager had meant to hold #209 until the rehearsal ended.

## Workaround

#212 was handled as part of the rehearsal; #204 and #213 were held by their windows until the revert (#207) merged and production was green. For a future rehearsal: turn auto-merge off on open pull requests first, or rehearse when none is approved.
