---
date: 2026-12-03
ticket: 272
cost: one of item 3's two parts waited on a question until the Project Manager answered
followUp: Fixed in this pull request (#272), after the Project Manager's answer of 3 Dec 2026 on #272
---

## What happened

Item 3 asks that a failed orphan listing stop the run instead of opening blind, but `tests/site-agents-follow-ups-hardening.spec.ts` (added by #253, pull request #270) pinned the opposite: its test "a listing that fails is only a missed safety net: the follow-up still opens once" expected `openFollowUps` to succeed when the `GET /issues?state=open&labels=…` listing rejects. The ticket allowed changing only `tests/site-agents-follow-ups.spec.ts`, so the window stopped and asked rather than change that test (checked: that test's source in the worktree, `g.gh.all = … Promise.reject(new Error('500'))` then `toHaveLength(1)`).

## Workaround

The Project Manager answered "change the old test" (3 Dec 2026, on #272). `findOrphan` now throws when the listing fails, so the run stops and a re-run tries again, and the old test was renamed to "a listing that fails stops the run (#272): nothing is opened blind, and a re-run tries again" with assertions to match. Changing an existing file under `tests/**` waits for the Project Manager's approval.
