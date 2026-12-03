---
date: 2026-12-02
ticket: 216
cost: a few minutes telling old errors from new ones
followUp: none
---

## What happened

`npx tsc --noEmit -p .` on a fresh worktree of `main` (`799ccd9`) exits 2 with 62 errors, all `TS2307: Cannot find module './….astro'` from the `index.ts` files under `src/components/ui/`. Plain `tsc` doesn't resolve `.astro` imports, so the command can't be used as a pass or fail signal for a ticket.

## Workaround

Filtered its output for the changed files (`.github/agents/production-rules.ts`, `tests/production.spec.ts`, `tests/site-agents-production.spec.ts`): no errors there. `npx astro check` would be the command that understands `.astro` files.
