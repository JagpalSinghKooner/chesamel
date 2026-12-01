---
date: 2026-12-01
ticket: 81
cost: one failed test run, a few minutes
followUp: none
---

## What happened

A fresh worktree has no `node_modules`. Linking the main checkout's instead failed: its install was older than `main` (no `pagefind`), so Playwright's web server couldn't load the Astro config.

## Workaround

`npm ci --os=darwin` inside the worktree. Every worktree needs its own install.
