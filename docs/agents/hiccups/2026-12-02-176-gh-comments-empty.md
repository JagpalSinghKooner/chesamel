---
date: 2026-12-02
ticket: 176
cost: one wasted command and a minute
followUp: none
---

## What happened

`gh issue view 176 --comments`, run as `chesamel-bot` from a local window, printed nothing at all (exit 0, no ticket body either), so the ticket couldn't be read that way.

## Workaround

Read it with `gh issue view 176 --json title,body,comments,labels` into a scratch file and printed the fields with `node`, which showed the body and every comment.
