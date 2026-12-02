---
date: 2026-12-02
ticket: 90
cost: #209 merged during the #175 rollback rehearsal, against the Project Manager's choice to hold it; its production check failed on the rehearsal's break and opened #212
followUp: a way to hold an approved agent pull request (a `hold` label that the Policy check or the auto-merge step respects), for the Project Manager to decide
---

## What happened

The Project Manager approved #209 while production-red issue #210 held every pull request. #210 then closed (the #175 rehearsal lifting the hold), the Policy check went green, and the auto-merge the Report job had turned on squashed #209 at 20:45 UTC. A minute later the Project Manager chose to hold #209 until the rehearsal was over, because `main` still carried #206's deliberate break. It was already merged, so its production check met the break and opened #212.

"Allow auto-merge" is on now (#76), so approving an agent pull request means it merges the moment every check is green. There is no way to approve it and still hold it.

## Workaround

The #175 window took #212 as part of the rehearsal; #209 stays. Other windows hold their merges until #175 says #207 (which removes the break) is merged. To hold an approved agent pull request now, turn its auto-merge off first: `gh pr merge <n> --disable-auto`.
