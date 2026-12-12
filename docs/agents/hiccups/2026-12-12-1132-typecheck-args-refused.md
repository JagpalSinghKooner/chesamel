---
date: 2026-12-12
ticket: 1132
cost: one refused command, a few seconds
followUp: none
---

## What happened

`node scripts/typecheck.mjs` with file paths after it was refused by the runner ("This command requires approval"), though the run rules name the script. Only the bare `node scripts/typecheck.mjs` is allowed.

## Workaround

Ran `node scripts/typecheck.mjs` with no arguments, which type-checks the whole project; it passed.
