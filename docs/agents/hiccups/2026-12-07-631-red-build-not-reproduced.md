---
date: 2026-12-07
ticket: 631
cost: a fix run on #675 that found nothing to fix, about 15 minutes
followUp: none
---

## What happened

A fix run on #675 was started by an `Agent review` titled `Red check` on c78ebbb (a merge of `main` at b260468) saying only "`Build and test` is failure". The run rules forbid reading the CI log, so the run had to reproduce it. At c78ebbb, `npx playwright test tests/site-agents- tests/policy- tests/local-token-guard.spec.ts --reporter=dot` printed `5 skipped, 1601 passed`. After `git merge origin/main` (e8d12fd), `npm run check` printed `0 errors`, `npm run check:toolkit` printed `Toolkit rules: no violations.`, `npx playwright test tests/site-agents- tests/policy- --reporter=line` printed `5 skipped, 1552 passed` and `tests/local-token-guard.spec.ts` printed `67 passed`. The pull request's diff against `main` changes no file under `src/`, `public/` or `urls/`, so the only specs left that could fail are the site specs, which run the whole site and which the run rules say not to run in full.

Unverified: which test failed on c78ebbb. It may be a flaky site test, or a failure that `main`'s own CI shows too.

## Workaround

None in code: the merge of `main` gives a new head, so CI runs again. If `Build and test` is red again on a head whose diff touches no site file, the failing test's name, which the Reviewer's `Red check` review doesn't give, is what a fix run needs.
