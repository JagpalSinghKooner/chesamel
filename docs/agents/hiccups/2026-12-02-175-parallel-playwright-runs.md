---
date: 2026-12-02
ticket: 175
cost: one false failure and a re-run of one page
followUp: none
---

## What happened

A long Playwright run against production was going when a second `npx playwright test` started in the same worktree. Playwright empties `test-results/` when a run starts, so the first run's trace file vanished and `/insights/blog/` failed with `browserContext.close: ENOENT … .trace`, not with a page error.

## Workaround

Re-ran that page alone: it passed. Never start a second Playwright run in a folder while one is going.
