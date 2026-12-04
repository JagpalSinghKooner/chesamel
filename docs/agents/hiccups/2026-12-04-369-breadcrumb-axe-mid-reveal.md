---
date: 2026-12-04
ticket: 369
cost: three local test runs in the rebase run (a few minutes); may cost a red `Build and test` attempt on CI
followUp: none
---

## What happened

In the rebase run on pull request #397, `npx playwright test tests/breadcrumb-colours.spec.ts --repeat-each 3` failed 2 of 12 runs, only on `/insights/our-work/` (once at 1440px, once at 390px). Its colour assertions passed. axe's `color-contrast` saw the first link as #909599 on #fafafa (2.89:1), with the strip still carrying `data-reveal` mid-fade (`html.motion [data-reveal]:not([data-in-view])` in `src/styles/global.css`), so axe sampled it partway through the scroll reveal's opacity. With the pre-merge `Breadcrumb.astro` put back, the same command failed 1 of 12, so the merge of `main` didn't cause it.

## Workaround

None in this run: mode `rebase` changes nothing but the merge. A fix would wait for the strip's `data-in-view` (or turn motion off) before running axe in `tests/breadcrumb-colours.spec.ts`.
