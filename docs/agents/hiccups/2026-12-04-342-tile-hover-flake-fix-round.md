---
date: 2026-12-04
ticket: 342
cost: one counted fix round on #344
followUp: "#338"
---

## What happened

`Build and test` went red on #344's head 2c15c69 (run 47418564982), and the Reviewer started fix round 1. The fix run can't read CI logs (`gh api` and `gh run view` are refused), so it looked for the red test locally. After `git merge origin/main`, `npm run check`, `npm run check:toolkit` and every spec reading the changed files passed (`npx playwright test tests/open-role-spacing.spec.ts tests/insight-detail.spec.ts tests/open-role-parity.spec.ts tests/section-layouts.spec.ts tests/button-sizes.spec.ts tests/career-card-dots.spec.ts` printed `87 passed`; smoke and a11y on the careers and Insight pages, `39 passed`). `npx playwright test tests/interactions-parity.spec.ts --repeat-each=5` printed `1 failed, 49 passed`: `tests/interactions-parity.spec.ts:16` (delivery model tiles at 390px) read `rgb(117, 69, 255)` for Indigo `rgb(115, 66, 255)`. That is the flake `docs/agents/hiccups/2026-12-04-310-tile-hover-test-flaky.md` logged on #304. #344 doesn't touch the Pillar pages' tiles.

Unverified: that this test is the one that went red on run 47418564982. The run couldn't read that run's log.

## Workaround

The fix round changed no code. It pushed `main` merged in, plus this file, so CI runs again. Editing the existing test would wait for the Project Manager, and #338 already asks for a wait that ends when the colour settles.
