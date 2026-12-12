---
date: 2026-12-12
ticket: 1337
cost: one wasted Developer run and a duplicate pull request (#1342), closed by hand
followUp: none
---

## What happened

#1337 (main red after #1324: a canary test that only passed in the evening) was answered by the Project Manager at 07:40 UTC, which restarted its Developer run at 07:40:55. A minute later #1322 merged (07:41) with the same test fix from its own fix round. #1337's run, started on the older `main`, opened duplicate pull request #1342. The local window's attempt to cancel the run was refused by its own permission check.

## Workaround

Closed #1342 and #1337 as fixed by #1322. Lesson: when a fix round on another pull request already fixes a `main-red` ticket's cause, check for it before answering the ticket, so the answer doesn't start a duplicate run.
