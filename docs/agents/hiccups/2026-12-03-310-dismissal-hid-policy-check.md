---
date: 2026-12-03
ticket: 310
cost: #239 and #275 blocked with every check green and an approval; one empty commit (0ae3aff) to unblock #239
followUp: "Fixed in #310"
---

## What happened

A push dismissed the Project Manager's approval, and `policy.yml`'s `pull_request_review: dismissed` run took the commit's oldest Actions check suite. `run.ts`'s `Policy check` is filed there, and the merge box ignores a check in a `pull_request_review` run's suite, so it showed "Expected — Waiting for status" while the API had it green. Re-running that run didn't help.

## Workaround

An empty commit gave fresh suites with no dismissal, and the approval carried over. The fix drops `dismissed` from `policy.yml`. To spot it: the owning run of the suite holding `Policy check` (`check_suite.id` against `actions/runs?head_sha=`) has event `pull_request_review`.
