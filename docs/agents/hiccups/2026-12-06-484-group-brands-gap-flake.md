---
date: 2026-12-06
ticket: 484
cost: three extra local runs (about 2 minutes) to rule out this change
followUp: a follow-up item in #484's pull request
---

## What happened

`tests/interactions-parity.spec.ts`'s "What We Do: Our Group Brands has its text under the heading at every width" failed once while running #484's touched tests: expected a 30px gap under the heading, got 31px. On `main` (27d29cf, the change stashed) `npx playwright test tests/interactions-parity.spec.ts -g "Our Group Brands" --repeat-each=5` failed 2 of 5 the same way, so it isn't #484's. The test sets no `reducedMotion` and reads the two boxes in separate calls, so it can catch the band's fade-in mid-move. Same cause as `2026-12-06-447-interactions-parity-1px-flake.md`.

## Workaround

None in #484 (changing that test is outside its ticket); listed as a follow-up.
