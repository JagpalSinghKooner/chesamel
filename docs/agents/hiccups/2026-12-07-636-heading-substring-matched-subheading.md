---
date: 2026-12-07
ticket: 636
cost: one failed test run and a fix, about 3 minutes
followUp: none
---

## What happened

The status issue's section-order test (`tests/site-agents-status.spec.ts`, "sections come in the order answered in Q1") found each heading with `text.indexOf('## Harness')`. #636 added `### Harness lane` under In flight, and `indexOf` matched `## Harness` inside it, so the Harness section looked as if it came second (`npx playwright test tests/site-agents-status.spec.ts` found `## Harness` at 497, before `## Next up` at 545).

## Workaround

Both order tests now find a heading only at the start of a line (`text.search(new RegExp('^' + heading, 'm'))`), so a `###` subheading never matches its `##` parent's name.
