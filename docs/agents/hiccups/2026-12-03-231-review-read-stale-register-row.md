---
date: 2026-12-03
ticket: 231
cost: one fix round (round 2 of 2)
followUp: none
---

## What happened

`Agent review` on 4163d77 (pull request #304) sent the pull request back because register row 80 ("Careers' 'Sorting' select and 'Query Found' count not built", "Back to live: #69") named a closed ticket with no follow-up item. This pull request never touched that row: it was on the branch only because the branch was behind `main`. `main` had already removed it in 070e30c (#69's pull request #239), which `git log 4163d77..origin/main -- docs/changes-from-live.md` lists. After `git merge origin/main`, `grep -n "Back to live: #69" docs/changes-from-live.md` printed nothing.

## Workaround

Fix round 2 only merged `main` in, which removes the row. A review that checks register rows naming closed tickets could compare against `main` merged into the head, or flag only rows the pull request's own diff touches, so a branch that is merely behind `main` doesn't spend a fix round.
