---
date: 2026-12-02
ticket: 191
cost: one failed test run, a minute
followUp: none; the #81 hiccup already says every worktree needs its own install
---

## What happened

The fresh worktree for #191 had no `node_modules`. Linking the main checkout's failed again for the same reason as #81: its install is older than `main`, so Playwright's web server couldn't load the Astro config.

## Workaround

`npm ci --os=darwin` inside the worktree, as `2026-12-01-81-worktree-node-modules.md` says. Read it before linking.
