---
date: 2026-12-07
ticket: 805
cost: local test runs had to skip the site build
followUp: none
---

## What happened

The main checkout's `node_modules` has no `pagefind`, which `astro.config.mjs` imports, so local worktrees that symlink it can't start Playwright's web server or run `npm run check`. Builders ran the harness specs with `BASE_URL=http://localhost:1` (no server needed) and site tickets ran `npm ci --os=darwin` in their own worktree.

## Workaround

Run `npm install --os=darwin` in the main checkout so the shared `node_modules` is complete.
