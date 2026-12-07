---
date: 2026-12-07
ticket: 631
cost: a fix round spent finding which test was red and that main itself was red, about 15 minutes
followUp: none
---

## What happened

Fix round on #675 was started by an `Agent review` titled `Red check` that said only "`Build and test` is failure", on a head that only merged `main` in. The run rules forbid reading the CI log, so the Harness Developer ran `npm run check` (0 errors) and every `tests/site-agents-*` and `tests/policy-*` spec locally (`1472 passed, 2 failed, 5 skipped`). Both failures were in `tests/site-agents-gh-api-limit.spec.ts`, which #675 doesn't touch: `coordinator-watch.yml:watch` runs `gh` on the job token without installing `.github/actions/gh-api-limit`. That job came from #632 (merged as 48bbe16) and the test from #586 (merged as 351ac13, straight after it), so each pull request was green on its own and `main` turned red once both landed.

Unverified: that this is what turned `Build and test` red on 8c33e13; it is the only failure the touched and related specs reproduce.

## Workaround

Fixed in #675 first, then on `main` by #683 (024d48a), which made the same change: `coordinator-watch.yml`'s `watch` job installs the wait first, with `timeout-minutes: 70`, and both specs list it. #675's merge of `main` took `main`'s copy, so #675 no longer changes those files. As on #632 (`2026-12-06-632-red-check-no-log.md`), a `Red check` review that named the failing tests would have saved the search, and a pull request merged after another isn't re-tested against it.
