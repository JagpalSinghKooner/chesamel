---
date: 2026-12-04
ticket: 229
cost: a third fix round on #305 for one `existing: #295` marker, and another full rebuild of the pull request body
followUp: Fixed in #337 (a fix run gets its pull request's current body in its context file and edits it in place), marked by #418
---

## What happened

`Agent review` of 075951d sent #305 back because the first `## Follow-ups` bullet had lost its `existing: #295`. chesamel-bot's comment on #229 (2026-12-04T19:02) said the body carried it, but the previous fix round rebuilt the body from the branch diff (`2026-12-04-229-fix-round-rebuilds-body.md`) without seeing that edit, so it dropped it. A fix round can't read the pull request's current body (`gh pr view` and `gh api` are refused, and the context file doesn't include it), so any edit made to the body by hand between rounds is lost on the next rebuild.

## Workaround

Rebuilt the body again from the branch diff, the `screenshots` branch's `pr-305/` files and fresh `measure.mjs` runs on live and `--ours`, with `| existing: #295` on the first follow-up, and replaced it with `gh pr edit 305 --body-file`. Fourth time across two tickets: the fix-mode context file could include the pull request's current body.
