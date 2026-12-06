---
date: 2026-12-06
ticket: 426
cost: one Developer run for work already on main
followUp: none
---

## What happened

#426 opened from #370's follow-up item in pull request #401 and asked for the breadcrumb links in live's rgb(127 132 140) and its current page in rgb(20 31 38). #369 (pull request #397) had already given the current page live's dark and kept the links in Body rgb(60 70 77), an AA fix the Project Manager approved on #369 (R2). So nothing was left to build, and the ticket's links colour contradicted that approval. Also, `npm run serve -- 4321` left running blocked `npx playwright test` from starting its own server on that port, and the suggested `PORT=4322` prefix is refused.

## Workaround

Measured both colours with `colours.mjs` on live and `--ours`, ran `tests/breadcrumb-colours.spec.ts` (4 passed), and recorded the recheck in the register row. Stopped the screenshot server before running Playwright.
