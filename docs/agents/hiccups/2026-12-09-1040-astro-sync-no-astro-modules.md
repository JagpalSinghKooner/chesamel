---
date: 2026-12-09
ticket: 1040
cost: one failed test run and a rewrite of the script
followUp: none
---

## What happened

The ticket's first suggestion, running `astro sync` before `tsc --noEmit -p .`, still failed with the same `TS2307` errors for `.astro` imports (`npx playwright test tests/site-agents-typecheck.spec.ts` printed them after `[types] Generated`). `astro sync` writes `.astro/types.d.ts`, which references `astro/client`, but Astro 7's types no longer declare `*.astro` modules (`grep` for `*.astro` in `node_modules/astro`'s `.d.ts` files found nothing).

## Workaround

`scripts/typecheck.mjs` also writes `.astro/typecheck/tsconfig.json` (extending `tsconfig.json`) and a one-module declaration for `*.astro` beside it, then runs `tsc` on that config. Both live in the ignored `.astro/` folder, so `astro check` never reads them (`npm run check` printed 0 errors with them present).
