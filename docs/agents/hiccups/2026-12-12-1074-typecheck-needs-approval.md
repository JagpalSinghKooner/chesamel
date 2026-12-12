---
date: 2026-12-12
ticket: 1074
cost: one refused command; the four changed scripts were type-checked only through `npm run check` and the specs that load them
followUp: none
---

## What happened

The Harness Developer's run rules say to type-check `.ts` files alone with `node scripts/typecheck.mjs` (#1040), but on this run the runner refused `node scripts/typecheck.mjs <files>` with "This command requires approval", like any command not on the allow list.

## Workaround

Relied on `npm run check` (0 errors) and `tests/site-agents-context-parts.spec.ts`, which starts each of the four changed context scripts and sees it get past its imports to its own input check.
