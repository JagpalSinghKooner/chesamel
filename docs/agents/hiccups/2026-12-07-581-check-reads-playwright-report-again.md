---
date: 2026-12-07
ticket: 581
cost: a 13.1 MB `npm run check` output and a second run of the check, a few minutes
followUp: none
---

## What happened

The same as `2026-12-02-163-check-reads-playwright-report.md`. A deliberately failing run of `tests/header-logo-breadcrumb-flip.spec.ts` (to show the test catches a short scroll) left `playwright-report/trace/` behind, and `npm run check` (`astro check`) then read its minified `sw.bundle.js` and printed 13.1 MB of hints, burying the result line.

## Workaround

`git clean -fdX playwright-report test-results` (both are git-ignored), then `npm run check` again, which printed `0 errors`, `0 warnings`. Excluding `playwright-report/` and `test-results/` from `astro check` (`tsconfig.json`'s `exclude`), as the earlier hiccup suggests, would stop it.
