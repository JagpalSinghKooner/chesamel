---
date: 2026-12-04
ticket: 357
cost: one refused command and a restart of the order of steps, a couple of minutes
followUp: none
---

## What happened

With the screenshot server (`npm run serve -- 4321`) running in the background, `npx playwright test tests/section-layouts.spec.ts …` stopped at once: "Port 4321 is taken by process 3828 (node scripts/serve-dist.ts 4321) … run with `PORT=4322`". The Developer's command rules refuse a command with a variable in front, so `PORT=4322 npx playwright test …` was refused ("requires approval").

## Workaround

Took the screenshots first, stopped the background server, then ran the Playwright tests on their own port 4321. A Role that measures with `--ours` and tests in one run has to order the two that way.
