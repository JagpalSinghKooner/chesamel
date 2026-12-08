---
date: 2026-12-08
ticket: 936
cost: a few minutes
followUp: none
---

## What happened

The local window built #936 in a worktree with `node_modules` linked to the main checkout's. `npm run check` failed with "Cannot find module 'pagefind'": `main`'s `package.json` now lists `pagefind`, but the main checkout's `node_modules` was installed before that and lacks it.

## Workaround

Drop the link and run `npm ci --os=darwin` in the worktree (this Mac's `.npmrc` says `os=linux`), then `npm run check` passes. A linked `node_modules` is only safe while the main checkout's install matches `main`'s lockfile.
