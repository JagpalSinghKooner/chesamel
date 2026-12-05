---
date: 2026-12-05
ticket: 0
cost: PR #440 sat blocked after its approval; one extra commit to get a review
followUp: none
---

## What happened

PR #440 (hiccup files, no ticket) got a red `Policy check` that only waited for the Project Manager's approval, so `Agent review` posted "A required check is red, so the Reviewer didn't run". After the approval the `Policy check` re-ran green (22:08 UTC), but no review followed: the sweep (`review-sweep.ts`) printed "#440 at 232f469: skip, already has `Agent review` on its head", counting the red not-run review as done. Unverified: whether an `agent-pr` pull request held only for approval hits the same gap.

## Workaround

Pushed this file as a new commit, so the new head gets CI and a fresh `Agent review`.
