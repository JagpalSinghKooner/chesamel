---
date: 2026-12-04
ticket: 309
cost: one retry
followUp: none
---

## What happened

Writing #327's body to the session's scratchpad with a heredoc failed with "no such file or directory": the scratchpad folder named in the session didn't exist yet. `gh issue create --body-file` then failed on the missing file, so nothing was posted.

## Workaround

Make the scratchpad folder (`mkdir -p`) before the first write to it.
