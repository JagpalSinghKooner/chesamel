---
date: 2026-12-04
ticket: 322
cost: one Agent review on #353 (81bb31c) posted as "red check" without reviewing; a new push was needed to get a real review
followUp: none
---

## What happened

The first `Policy check` on #353's head 81bb31c failed with "The policy check could not run": GitHub answered `GET /actions/runs/47423291975/jobs` with a 502. The review gate read that red check five minutes later and posted `Agent review: red check`, without reviewing. A re-run of the policy a minute after that came back as approval only, but by then the head already had its `Agent review`, so the sweep wouldn't start another. #353 isn't an `agent-pr`, so nothing else started either.

## Workaround

Pushed this hiccup file to get a fresh head, CI and review. A `Policy check` that "could not run" is a GitHub failure, not the pull request's: the policy job could retry a 5xx itself, or the gate could re-run it once, as it does a red first CI attempt.
