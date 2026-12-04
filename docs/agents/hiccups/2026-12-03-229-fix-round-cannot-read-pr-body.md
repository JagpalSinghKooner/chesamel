---
date: 2026-12-03
ticket: 229
cost: one fix round stopped with needs-human
followUp: none
---

## What happened

`Agent review` sent #305 back for one missing `## Follow-ups` item (ADR-0007's atom list still names the deleted ImagePlaceholder). The fix changes only the pull request body. In mode `fix` the Developer may run `gh pr edit 305 --body-file <file>`, but `gh pr view` and `gh api` are forbidden and `.site-agent/context.md` doesn't include the pull request's current body. `gh pr edit` can only replace the whole body. A fresh runner doesn't have the body file from the build run. So the item can't be added without rewriting the body from nothing, which risks losing its measurements table, register rows and screenshot links.

## Workaround

The fix run merged `main`, pushed, and stopped with `needs-human`, giving the exact line for the Project Manager to add. Putting the pull request's current body in the fix-mode context file would let a body-only finding be fixed by the agent.
