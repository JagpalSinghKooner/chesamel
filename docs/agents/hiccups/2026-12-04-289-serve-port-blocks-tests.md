---
date: 2026-12-04
ticket: 289
cost: one refused command and a re-ordering of steps, a couple of minutes
followUp: none
---

## What happened

With the screenshot server (`npm run serve -- 4321`) running in the background, `npx playwright test tests/team-photo-hover.spec.ts …` stopped at once: "Port 4321 is taken by process 4719 (node scripts/serve-dist.ts 4321), so the tests can't start their own server on it. … run with `PORT=4322`". `PORT=4322 npx playwright test …` was then refused ("requires approval"), as the Developer's command rules refuse a variable in front of a command. The same as #341 and #357.

## Workaround

Took every `--ours` measurement and screenshot first, stopped the background server, then ran the Playwright tests on port 4321.
