---
date: 2026-12-05
ticket: 383
cost: one red `Build and test` and a fix run
followUp: none
---

## What happened

PR #403 added two type size tokens to `@theme static` in `src/styles/global.css` (`--text-sidebar-title-phone`, `--text-sidebar-title`) but not to `src/lib/type-sizes.ts`, the list `cn` reads so it doesn't take a size class for a colour class. `tests/theme-parity.spec.ts` ("every type size token in global.css is listed for cn, and no other") failed in CI. The build run picked the tests it touched by name (`sidebar-heading`, `open-role-side-column`, `style-guide`, `theme`) and didn't include `theme-parity.spec.ts`.

## Workaround

Added both names to `src/lib/type-sizes.ts`. A new `--text-*` token always needs `tests/theme-parity.spec.ts` run alongside the touched tests; a note next to the `@theme static` block, or in the run rules, would catch it before CI.
