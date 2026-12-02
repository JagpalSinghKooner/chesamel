---
date: 2026-12-02
ticket: 174
cost: a few minutes; one local check couldn't run
followUp: none
---

## What happened

In a local worktree whose `node_modules` was a symlink to the main checkout's (to skip a full install), `npm run check` (`astro check`) failed with "Cannot find module 'pagefind' imported from src/search-index.mjs": Node resolves the package from the symlink's real path, outside the worktree.

## Workaround

Ran the Playwright specs the change touches and `npm run check:toolkit` locally (both green), type-checked the changed files with `npx tsc --noEmit`, and left the full `astro check` to `Build and test` in CI. A worktree that needs `astro check` locally installs its own `node_modules` (`npm install --os=darwin` on this Mac).
