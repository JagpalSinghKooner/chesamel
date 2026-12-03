---
date: 2026-12-02
ticket: 230
cost: one extra command
followUp: none (same cause as 2026-12-02-176-gh-comments-empty.md)
---

## What happened

`gh issue view 230 --comments` printed nothing at all, as it did for #176's window the same night, so the ticket couldn't be read the way the task said.

## Workaround

`gh issue view 230 --json title,body,comments,labels,state` into a scratch file, then printed the body and each comment with Node.
