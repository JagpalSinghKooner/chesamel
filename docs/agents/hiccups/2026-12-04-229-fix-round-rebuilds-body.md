---
date: 2026-12-04
ticket: 229
cost: a second fix round on #305 for one Follow-ups line, and a full rebuild of the pull request body with fresh measure.mjs runs on live and ours
followUp: Fixed in #337 (a fix run gets its pull request's current body in its context file and edits it in place), marked by #418
---

## What happened

`Agent review` sent #305 back a second time for the same missing `## Follow-ups` item, because the first fix round stopped with `needs-human` rather than rewrite a body it couldn't read (`2026-12-03-229-fix-round-cannot-read-pr-body.md`). The review asked the Project Manager to add the line by hand, but the ticket restarted as an agent fix round, whose context still holds no pull request body. As on #87 (`2026-12-03-87-fix-round-rebuilds-body-again.md`), the body was rebuilt from the branch's diff against `main`, the `screenshots` branch's `pr-305/` files and fresh `measure.mjs` output, to add one line.

## Workaround

Rebuilt the body and replaced it with `gh pr edit 305 --body-file`, and committed this hiccup so the push starts a fresh review. Third time across two tickets: the fix-mode context file could include the pull request's current body.
