---
date: 2026-12-02
ticket: 158
cost: the pull request body rewritten from the diff instead of edited
followUp: Fixed in #337 (a fix run gets its pull request's current body in its context file and edits it in place), marked by #418
---

## What happened

Fix round 1 changed what the pull request's `## Handoff` must say, but a fix run may not read its own pull request (`gh pr view` is refused, and the context file carries only the review, not the body). Updating the body with `gh pr edit --body-file` therefore meant writing it again from the diff and the ticket, not editing the existing one.

## Workaround

Rewrote the whole body from the branch's diff, the ticket and the review. For a Deciding chat: the fix-mode context file could include the pull request's current body, so a fix run edits it rather than rewrites it.
