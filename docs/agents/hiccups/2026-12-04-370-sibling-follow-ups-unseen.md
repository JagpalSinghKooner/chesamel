---
date: 2026-12-04
ticket: 370
cost: a register row still "Status unclear" for the breadcrumb's colours
followUp: none
---

## What happened

#370 settled the rule under the breadcrumb strip, one of the three differences #357's register row listed. The colours are left, and the row needs an open ticket or a follow-up item for them. As on #368 (`docs/agents/hiccups/2026-12-04-368-sibling-follow-ups-unseen.md`), the context file doesn't list #357's other follow-up tickets and a Developer run can't look them up (`gh issue view` and `gh api` are refused), so the run can't name the colours' ticket with `existing: #n` or tell whether a new item would open a duplicate.

## Workaround

The row keeps #357's other follow-ups for the colours, marked "Unverified", as #368 did, and no new follow-up item was added. A context file that listed a ticket's sibling follow-ups (the parent's open sub-issues) would settle it.
