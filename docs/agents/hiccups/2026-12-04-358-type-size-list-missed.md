---
date: 2026-12-04
ticket: 358
cost: one red `Build and test` and a fix round
followUp: none
---

## What happened

Two new `--text-*` tokens were added to `@theme static` in `src/styles/global.css` without listing them in `src/lib/type-sizes.ts`, so `tests/theme-parity.spec.ts` ("every type size token in global.css is listed for cn, and no other") failed in CI. The first run tested only its own new spec and the role page tests, not the theme parity spec, which no role-page change would otherwise touch.

## Workaround

Added `sidebar-copy` and `sidebar-copy-phone` to `typeSizes`. A change adding a `--text-*` token should run `tests/theme-parity.spec.ts` too.
