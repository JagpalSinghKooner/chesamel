---
date: 2026-12-09
ticket: 1184
cost: one refused command, under a minute
followUp: none
---

## What happened

`node scripts/typecheck.mjs tests/production-console.ts tests/production-console.spec.ts tests/production.spec.ts` was refused by the runner ("This command requires approval"): the allow rule takes the script with no file arguments.

## Workaround

Ran `node scripts/typecheck.mjs` with no arguments, which type-checks the whole project; it printed "typecheck: passed".
