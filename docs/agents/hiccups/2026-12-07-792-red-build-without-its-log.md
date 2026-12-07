---
date: 2026-12-07
ticket: 792
cost: two fix rounds spent without knowing which test failed
followUp: none
---

## What happened

`Agent review` on bd6c384 said only "`Build and test` is failure". A fix run can't read the run's log or annotations: `gh api` and `gh run view` are not among its commands, and the context file names only the check. So the run couldn't tell which test failed.

Locally, on the branch with `main` merged in, `npm run check` reported 0 errors. `npx playwright test tests/site-agents- tests/policy-` gave 1,932 passed and 5 skipped. `npx playwright test tests/role-scope.spec.ts tests/port-check.spec.ts tests/ci-shards.spec.ts tests/interactions-parity.spec.ts` gave 99 passed. Those are the other specs that read `ci.yml`, `playwright.config.ts` or `.github/`, plus the Podcast test below. The pull request was built on `main` at 9f91898. Since then, `main` has fixed a timing-dependent site test: 1e587d5 (#817), "Podcast Read more test waits for the episodes Section to finish revealing".

## Workaround

Merged `main` and let CI run again. That didn't help: the cause was in this pull request, not in a site test (below).

## The real cause

Both reds (bd6c384 and 82379bb) came from this pull request's own shard step. It set an environment variable named `SITE` (whether the touched tests need the site). Astro reads `SITE` as the site's own URL, and `src/lib/share-image.ts` calls `new URL(path, import.meta.env.SITE)`, so in full mode the empty value failed every build with `Invalid URL` and Playwright's web server never started (the local window read run 47869004214's log; ticket comment on #792 at 16:49). The local window renamed it `NEEDS_SITE`, and `tests/site-agents-test-selection-ci.spec.ts` checks the step never sets `SITE`. Lesson: never set `SITE` in the build's environment. A fix round can't read a run's log, so it guessed at timing-dependent site tests; the context file for a fix round should name the failing step's error, for example from the run's annotations the way the `flaky` job reads them (#794).
