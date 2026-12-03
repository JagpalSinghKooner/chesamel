---
date: 2026-12-02
ticket: 219
cost: a few minutes sorting real errors from noise
followUp: none
---

## What happened

`npx tsc --noEmit -p .` in a fresh worktree reported 62 errors, all `TS2307: Cannot find module './<name>.astro'` from the `src/components/ui/*/index.ts` files: plain `tsc` can't read `.astro` imports, so it isn't a clean check for the repo, only for the `.github/agents` and `tests` files.

## Workaround

Filtered the output to `.github/` and `tests/` (none there) and checked that every error was a `TS2307` `.astro` import, so none came from this ticket's files.
