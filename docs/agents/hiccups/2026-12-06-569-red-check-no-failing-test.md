---
date: 2026-12-06
ticket: 569
cost: a fix round spent without knowing what failed
followUp: For the Project Manager: whether a fix run's context should name the failing tests of a red `Build and test` (the shards' failed titles), since the run may not read CI's log
---

## What happened

Fix round 1 of #669 started from an `Agent review` titled `Red check` that said only "`Build and test` is failure" (run 47704687832). The fix run may not read the CI log (`gh run view` and `gh api` are refused), and the context file names no failing test. Locally, after `git merge origin/main`: `npm run check` printed 0 errors, `npm run check:toolkit` printed "Toolkit rules: no violations", and `npx playwright test site-agents- policy- ci-shards local-token-guard` printed 1474 passed, 5 skipped, 3 failed. The 3 failures were all in `tests/site-agents-harness-push.spec.ts`, which #669 doesn't touch: `fatal: cannot use bare repository '/tmp/harness-push-…/origin.git' (safe.bareRepository is 'explicit')`. `git config --show-origin --get-all safe.bareRepository` printed `file:/home/runner/.gitconfig explicit`, set on the Harness Developer's runner, not by the repo (a search of `.github`, `scripts` and `tests` for `bareRepository` finds nothing). So the red couldn't be reproduced here.

## Workaround

Committed the merge of `main` so CI runs again on the current `main`, and said so in the pull request's handoff. If `Build and test` is red again, the second round, or the Project Manager, needs the failing test's name from the run's `playwright-report-shard-<n>-of-3` artifact.

## Fix round 2

`Build and test` was red again on 97c129f (review run 47705846432), still with no failing test named. `git config --global --list --show-origin` printed only `file:/home/runner/.gitconfig safe.barerepository=explicit`: a setting on the runner, which no file in the repo makes. Unverified: that CI's `ubuntu-latest` shards carry the same setting, so the 3 harness-push tests are what failed there. Round 2 made `tests/site-agents-harness-push.spec.ts` read its bare origin with `git --git-dir <origin>` rather than with it as the working directory, which `explicit` allows; `npx playwright test tests/site-agents-harness-push.spec.ts` then printed 12 passed. If `Build and test` is still red, the cause is elsewhere and the artifact names it.
