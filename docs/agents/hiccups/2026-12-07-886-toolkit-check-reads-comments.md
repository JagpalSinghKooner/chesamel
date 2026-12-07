---
date: 2026-12-07
ticket: 886
cost: two extra runs of npm run check:toolkit
followUp: none
---

## What happened

`npm run check:toolkit` refused a JSX comment in `Header.astro` that quoted live's colour, first as `rgb(181, 186, 191)` (`colour-function`) and then as `` `border-strong` grey `` (`colour-class`), though neither was a class or a style. The check reads comment text as code.

## Workaround

The comment names "the strong border role, live's exact colour" instead, and the exact value stays in the register row, the test and the pull request. A comment in a Component that quotes a measured colour has to avoid both shapes.
