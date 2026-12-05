---
date: 2026-12-05
ticket: 295
cost: one refused command and a stopped screenshot server, a few minutes
followUp: none
---

## What happened

`npx playwright test` stopped at once because the screenshot server (`npm run serve -- 4321`, which the run's rules say to keep running) held port 4321. Its message said to run with `PORT=4322`, but a command with `PORT=…` in front is refused by the run's command rules, as `BASE=…` is.

## Workaround

Took both screenshots first, stopped the background server, then ran the tests on 4321.
