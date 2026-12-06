---
date: 2026-12-02
ticket: 85
cost: fix round 2's measurement rows and its Handoff change can't reach the pull request body
followUp: Fixed in #337 (a fix run gets its pull request's current body in its context file and edits it in place), marked by #418
---

## What happened

`Agent review` on `3094809` asked fix round 2 to add rows to the pull request's measurement table and to source a line in its `## Handoff`. Both live in the pull request body. A fix run's context holds the review and the ticket, never the body, and `gh pr view` and `gh api` are refused. `gh pr edit 208 --body-file` would replace the whole body (register, screenshots, handoff), which this run can't rebuild.

## Workaround

As in fix round 1, the new measurement rows and the corrected Gotcha were posted as a comment on #85, which the Reviewer reads, instead of editing the body.
