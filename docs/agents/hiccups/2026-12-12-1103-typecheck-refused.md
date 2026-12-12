---
date: 2026-12-12
ticket: 1103
cost: one refused command; the type check rested on npm run check instead
followUp: none
---

## What happened

`node scripts/typecheck.mjs .github/agents/status-reads.ts` was refused with "This command requires approval" in the Harness Developer's run, though its run rules say to type-check `.ts` alone with it (#1040).

## Workaround

Relied on `npm run check` (`astro check`, which covers the `.ts` files it reached: 0 errors) and the specs that import `status-reads.ts`.
