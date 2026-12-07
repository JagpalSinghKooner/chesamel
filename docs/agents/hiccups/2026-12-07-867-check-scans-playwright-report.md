---
date: 2026-12-07
ticket: 867
cost: one 13 MB output to dig the result line out of
followUp: none
---

## What happened

`npm run check` (`astro check`), run after `npx playwright test tests/site-agents-red-check.spec.ts`, printed 13.1 MB: it type-checked Playwright's own trace viewer bundle under `playwright-report/` (git-ignored, left by the test run), for example `playwright-report/trace/sw.bundle.js:4:2918 - warning ts(6133)`, and printed every hint with the minified line. The result itself was clean: "Result (585 files): 0 errors, 0 warnings, 186 hints".

## Workaround

Searched the saved output for its `Result (` line. Running `npm run check` before any Playwright test, or with no `playwright-report/` in the checkout, avoids it.
