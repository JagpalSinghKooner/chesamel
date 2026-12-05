---
date: 2026-12-05
ticket: 360
cost: one failed local test run, a minute
followUp: none
---

## What happened

In a new worktree with `node_modules` linked to the main checkout's, `npx playwright test` stopped before any test: its web server couldn't load the Astro config ("Cannot find module 'pagefind'", the main checkout's install is older than `package.json`). Same cause as `2026-12-01-81-worktree-node-modules.md`.

## Workaround

The site-agents specs need no server, so ran them with `BASE_URL=http://localhost:4431` set, which skips `webServer` in `playwright.config.ts`. `Build and test` in CI runs the full suite on a clean install.
