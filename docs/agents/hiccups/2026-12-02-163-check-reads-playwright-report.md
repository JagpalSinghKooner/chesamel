---
date: 2026-12-02
ticket: 163
cost: a 13 MB `npm run check` output to dig the result out of
followUp: none
---

## What happened

After a failed Playwright run left `playwright-report/trace/` behind, `npm run check` (`astro check`) also read its minified `sw.bundle.js` and printed thousands of hints from it, burying the result line ("0 errors, 0 warnings").

## Workaround

Read the last lines of the saved output. A Deciding chat could exclude `playwright-report/` and `test-results/` from `astro check` (`tsconfig.json`'s `exclude`).
