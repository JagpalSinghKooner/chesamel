---
date: 2026-12-04
ticket: 231
cost: one more fix round rewriting pull request #304's body, about 20 minutes
followUp: Fixed in #418 (a rebase run gets its pull request's current body in its context file and edits it in place when its merge changes the diff)
---

## What happened

The `rebase` run that merged `main` (with #229's pull request #305) into pull request #304 replaced this branch's role-title token and class with `main`'s names, but a `rebase` run changes nothing else, so the pull request body still named `openRoleTitle` and `text-open-role-title` and quoted the old register row 150. `Agent review` on that merge head (8d2a779) sent it back for the body alone. The fix run again could not read the body (`gh pr view` is refused), so it was rebuilt from `git diff origin/main...HEAD`, fresh `measure.mjs` and `colours.mjs` runs and new screenshots.

## Workaround

Rebuilt the whole body. A `rebase` run whose merge changes the pull request's own diff could be allowed to update the body, or its context could include the body, so a stale body doesn't cost a counted review.
