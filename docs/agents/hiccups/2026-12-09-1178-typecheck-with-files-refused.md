---
date: 2026-12-09
ticket: 1178
cost: one refused command, under a minute
followUp: none
---

## What happened

`node scripts/typecheck.mjs scripts/csp-hashes.ts scripts/serve-dist.ts tests/security-headers.spec.ts tests/url-parity/preview-noindex.spec.ts` was refused ("This command requires approval"): the run allows `node scripts/typecheck.mjs` only with no arguments, though the run rules say to "type-check `.ts` alone with `node scripts/typecheck.mjs`", which reads as if it takes the files.

## Workaround

Ran `node scripts/typecheck.mjs` with no arguments, which checks the whole project and passed.
