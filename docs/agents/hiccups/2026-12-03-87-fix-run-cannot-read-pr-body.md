---
date: 2026-12-03
ticket: 87
cost: rewriting pull request #275's whole body from the register diff, the Brief and fresh measurements, with a risk of dropping something the first body held
followUp: Fixed in #337 (a fix run gets its pull request's current body in its context file and edits it in place), marked by #418
---

## What happened

Fix round on #275: the review asked for a new measurement-table row and a corrected handoff Gotcha, both in the pull request body. The fix run's context file holds the review and the ticket, not the pull request's current body, and `gh pr view` is refused, while `gh pr edit --body-file` replaces the whole body. So the body had to be rebuilt from scratch rather than edited.

## Workaround

Rebuilt the body from `git diff origin/main...HEAD -- docs/changes-from-live.md`, the Design Brief and today's `measure.mjs` output on live and `--ours`. The context file for a `fix` run could include the pull request's current body, so a fix edits it instead of rewriting it.
