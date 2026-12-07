---
date: 2026-12-07
ticket: 792
cost: a fix round spent without knowing which test failed
followUp: none
---

## What happened

`Agent review` on bd6c384 said only "`Build and test` is failure". A fix run can't read the run's log or annotations: `gh api` and `gh run view` are not among its commands, and the context file names only the check. So the run couldn't tell which test failed.

Locally, on the branch with `main` merged in, `npm run check` reported 0 errors. `npx playwright test tests/site-agents- tests/policy-` gave 1,932 passed and 5 skipped. `npx playwright test tests/role-scope.spec.ts tests/port-check.spec.ts tests/ci-shards.spec.ts tests/interactions-parity.spec.ts` gave 99 passed. Those are the other specs that read `ci.yml`, `playwright.config.ts` or `.github/`, plus the Podcast test below. The pull request was built on `main` at 9f91898. Since then, `main` has fixed a timing-dependent site test: 1e587d5 (#817), "Podcast Read more test waits for the episodes Section to finish revealing".

## Workaround

Merged `main` (bringing in #817) and let CI run the full suite again on the new head. Unverified: that the red was #817's test. If CI is red again, the context file for the next fix round should name the failing tests, for example from the run's annotations the way the `flaky` job reads them (#794).
