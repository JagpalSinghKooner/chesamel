---
date: 2026-12-06
ticket: 632
cost: a fix round spent finding which test was red, about 15 minutes
followUp: none
---

## What happened

Fix round 1 on #678 was started by an `Agent review` titled `Red check` that said only "`Build and test` is failure", with no failing test named, and the run rules forbid `gh api` and `gh run view`, so the Harness Developer couldn't read the CI log. `npm run check`, `npm run check:toolkit` and every `tests/site-agents-*` and `tests/policy-*` spec were run locally (`1404 passed, 3 failed, 5 skipped`). The three failures were all in `tests/site-agents-harness-push.spec.ts`, a spec the pull request doesn't touch: `fatal: cannot use bare repository '/tmp/harness-push-…/origin.git' (safe.bareRepository is 'explicit')`, from `/home/runner/.gitconfig` on the Actions runner (`git config --show-origin --get-all safe.bareRepository` printed `file:/home/runner/.gitconfig	explicit`; no workflow in `.github/` sets it). The spec ran `git log` and `git rev-parse` inside the bare origin.

Unverified: that this is what turned `Build and test` red on 86bf7a7; it is the only failure the touched and related specs reproduce.

## Workaround

The spec now reads the bare origin with `git --git-dir=<origin>` from its parent folder, which works whatever `safe.bareRepository` says. A `Red check` review that named the failing tests, or a context file quoting them, would have saved the search.
