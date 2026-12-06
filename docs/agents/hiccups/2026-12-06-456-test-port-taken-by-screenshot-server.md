---
date: 2026-12-06
ticket: 456
cost: one refused command, a server restart and a re-run of the tests
followUp: none
---

## What happened

With the screenshot server (`npm run serve -- 4321`) running in the background, `npx playwright test tests/case-study-body-headings.spec.ts` stopped at once: "Port 4321 is taken by process 4619 (node scripts/serve-dist.ts 4321) … run with `PORT=4322`". The suggested `PORT=4322 npx playwright test …` was refused by the run's command rules, which never match a command with a variable in front (as `BASE=…`, #153). Also, `measure.mjs` printed only the first two of the Case Study's four body h2s ("The Story", "The Challenge"): it lists only the first rows of each block, so "Our Approach" and "The Result" never showed in its output.

## Workaround

Took the screenshots first, then stopped the server and ran the tests on their own server. For the two headings `measure.mjs` cut off, the new test checks every `[data-case-study-body] h2` on the page, all four by name.
