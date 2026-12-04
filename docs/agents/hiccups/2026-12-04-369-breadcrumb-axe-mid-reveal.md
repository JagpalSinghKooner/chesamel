---
date: 2026-12-04
ticket: 369
cost: three local test runs in the rebase run (a few minutes); may cost a red `Build and test` attempt on CI
followUp: Fixed in pull request #397 (reduced motion in the test)
---

## What happened

In the rebase run on pull request #397, `npx playwright test tests/breadcrumb-colours.spec.ts --repeat-each 3` failed 2 of 12 runs, only on `/insights/our-work/` (once at 1440px, once at 390px). Its colour assertions passed. axe's `color-contrast` saw the first link as #909599 on #fafafa (2.89:1), with the strip still carrying `data-reveal` mid-fade (`html.motion [data-reveal]:not([data-in-view])` in `src/styles/global.css`), so axe sampled it partway through the scroll reveal's opacity. With the pre-merge `Breadcrumb.astro` put back, the same command failed 1 of 12, so the merge of `main` didn't cause it.

## Workaround

Mode `rebase` changed nothing but the merge. Fixed in pull request #397's next fix run: `tests/breadcrumb-colours.spec.ts` calls `page.emulateMedia({ reducedMotion: 'reduce' })` before loading the page, so `Base.astro` adds no `motion` class, the scroll reveal's opacity never applies, and axe samples the strip at full opacity. The test also checks `html` has no `motion` class before it measures. With it, `npx playwright test tests/breadcrumb-colours.spec.ts --repeat-each 4` passed 16 of 16.
