---
date: 2026-12-03
ticket: 272
cost: one of item 3's two parts left unbuilt, waiting on a question
followUp: a question in this pull request's Follow-ups for the Project Manager
---

## What happened

Item 3 asks that a failed orphan listing stop the run instead of opening blind, but `tests/site-agents-follow-ups-hardening.spec.ts` (added by #253, pull request #270) pins the opposite: its test "a listing that fails is only a missed safety net: the follow-up still opens once" expects `openFollowUps` to succeed when the `GET /issues?state=open&labels=…` listing rejects. The ticket allows changing only `tests/site-agents-follow-ups.spec.ts`, so the window may not change that test (checked: that test's source in the worktree, `g.gh.all = … Promise.reject(new Error('500'))` then `toHaveLength(1)`).

## Workaround

Built the rest of item 3 (the follow-ups spec's fake GitHub lists open issues and an issue's blockers) and left `findOrphan`'s failure handling as it was. Stopping the run is a one-line change in `findOrphan` (rethrow instead of returning `[]`) once the Project Manager allows that test to change with it.
