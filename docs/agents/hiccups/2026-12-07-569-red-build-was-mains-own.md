---
date: 2026-12-07
ticket: 569
cost: a counted red `Build and test` on c1bb4c0 and a `needs-human` stop for a failure the pull request didn't cause
followUp: none
---

## What happened

The fix run sent back on c1bb4c0 ("Agent review: red check", `Build and test` failure, run 47722415321) had no failing test to read: the context file names only the red check. c1bb4c0's base on `main` was 351ac13, where `tests/site-agents-gh-api-limit.spec.ts` fails 2 tests on `coordinator-watch.yml:watch` (logged as `2026-12-07-569-main-red-gh-api-limit-watch.md`). `git log -3 origin/main -- tests/site-agents-gh-api-limit.spec.ts` printed 024d48a (#633, 01:02 UTC), which adds `coordinator-watch.yml:watch` to that spec's list, after c1bb4c0 (00:11 UTC). After `git merge origin/main`, `npx playwright test` on the new spec, `gh-api-limit` and 14 more touched specs printed 424 passed, 5 skipped; `npm run check` 0 errors; `npm run check:toolkit` "no violations"; `npx playwright test --list` loaded every spec.

## Workaround

Merged `main` and changed nothing else. Unverified: that `main`'s gh-api-limit failure was the only red in run 47722415321; the run's log can't be read from a fix run.
