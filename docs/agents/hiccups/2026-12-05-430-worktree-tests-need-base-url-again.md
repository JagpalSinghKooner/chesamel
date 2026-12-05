---
date: 2026-12-05
ticket: 430
cost: one failed local test run, about 2 minutes
followUp: none (repeats docs/agents/hiccups/2026-12-05-360-worktree-tests-need-base-url.md)
---

## What happened

`npx playwright test tests/policy-check.spec.ts` in `.worktrees/430-local-windows` (node_modules linked to the main checkout's) failed before any test ran: `playwright.config.ts` starts `npm run build`, and Astro couldn't load `pagefind` from the worktree's `src/search-index.mjs`.

## Workaround

`BASE_URL=http://localhost:9 npx playwright test …` skips the web server; the spec files that only read code ran fine (1,020 passed).
