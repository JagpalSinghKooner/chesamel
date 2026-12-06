---
date: 2026-12-04
ticket: 231
cost: a fix round rewriting pull request #304's whole body from the branch, about 20 minutes
followUp: Fixed in #337 (a fix run gets its pull request's current body in its context file and edits it in place), marked by #418
---

## What happened

`Agent review` on 432536b sent pull request #304 back only for its body: the `## Follow-ups` chip item and the handoff's "For the next ticket" line had to be widened to cover the chips' colour and weight. A fix round's context file quotes the review but not the pull request's current body, and the Developer may not run `gh pr view` or `gh api`, while `gh pr edit --body-file` replaces the whole body. So the body (summary, register, measurement table, screenshot links, follow-ups and handoff) had to be rebuilt from `git diff origin/main...HEAD`, fresh `measure.mjs` runs and `git ls-tree origin/screenshots -- pr-304/`, and wording from the earlier body could not be kept word for word.

## Workaround

Rebuilt the body from those sources. A fix-round context that included the pull request's current body would let a body-only finding be fixed with a small edit instead of a rewrite.
