---
date: 2026-12-03
ticket: 87
cost: a second full rebuild of pull request #275's body (register, measurements, screenshots, handoff) to change one Follow-ups line, with fresh measure.mjs runs on live and ours to source it
followUp: Fixed in #337 (a fix run gets its pull request's current body in its context file and edits it in place), marked by #418; a body-only fix's empty commit is #348
---

## What happened

Fix round 1 on #275 asked for one change: shorten the second `## Follow-ups` item's `what`, which was over 200 characters, so the after-merge workflow could parse it. That section lives only in the pull request body. The fix run's context file holds the review but not the body, `gh pr view` is refused, and `gh pr edit --body-file` replaces the whole body. So, as in `2026-12-03-87-fix-run-cannot-read-pr-body.md`, the body was rebuilt from the branch's register diff, the Brief, the `screenshots` branch's `pr-275/` files and fresh `measure.mjs` output, to change a single line.

A body-only fix also starts no new `Agent review`, since only a push does, so the round needs a commit even when the code doesn't change.

## Workaround

Rebuilt the body, and committed this hiccup file so the push starts CI and a fresh review. The context file for a `fix` run could include the pull request's current body (second time on one ticket), and the Developer's run rules could say what to push when a finding is about the body only.
