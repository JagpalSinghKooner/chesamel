---
date: 2026-12-07
ticket: 634
cost: a fix round on #682 for a red check its own diff didn't cause, about 10 minutes
followUp: none
---

## What happened

Fix round 1 on #682 was started by an `Agent review` titled `Red check` saying only "`Build and test` is failure". `git merge origin/main` printed `Already up to date.`, so the red came with `main` itself. Running every `tests/site-agents-*` and `tests/policy-*` spec locally (`npx playwright test tests/site-agents- tests/policy- --reporter=dot` printed `2 failed, 5 skipped, 1477 passed`) showed both failures in `tests/site-agents-gh-api-limit.spec.ts`, about `coordinator-watch.yml:watch`, a file #682 doesn't touch: #632 (PR #678) added that workflow, with a `gh workflow run` step on the job token, and #586 (PR #674) added the test requiring every such job to install `.github/actions/gh-api-limit` first. Each passed on its own branch; merged one after the other, `main` broke.

Unverified: that these two are what turned `Build and test` red on bf8f531; they are the only failures the site-agents and policy specs reproduce, and the run rules forbid reading the CI log.

## Workaround

This fix round gives `coordinator-watch.yml`'s `watch` job the wait step (main's copy by its full path, `timeout-minutes: 70`, as `policy.yml`'s `relay`), adds it to the test's list, and moves `tests/site-agents-coordinator-watch.spec.ts`'s `gh` step check from step 0 to step 1. Unverified: every other open pull request built on this `main` is red on the same two tests until this merges, or until a separate fix lands on `main`.
