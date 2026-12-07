---
date: 2026-12-07
ticket: 756
cost: one failed test run, and the custom CSS rule written as its own function instead of inside findViolations
followUp: none
---

## What happened

1. The toolkit check's existing specs (`tests/toolkit-check.spec.ts`, `tests/toolkit-check-ticket-numbers.spec.ts`) pass small stylesheets such as `a { color: white; }` or `<style>.a { … }</style>` to `findViolations()` and expect only the colour rules back. A custom CSS rule inside `findViolations()` would have failed all of them, which are existing tests (a rule path).
2. Converting the Team Member bio's `details-expand` to `h-0`/`h-auto` made `tests/team-bio.spec.ts` fail: it reads the transition's first property as `block-size`, live's, and `h-*` animates `height`.

## Workaround

1. The new rule is `customStyleViolations()`, which `checkRepo()` runs beside `findViolations()` and `structureViolations()`; its own spec is `tests/toolkit-custom-css.spec.ts`.
2. Tailwind's logical size classes, `block-0` and `block-auto`, with `block-size` in the `details` transition token, so the bio still animates live's property and the spec stays as it was.
