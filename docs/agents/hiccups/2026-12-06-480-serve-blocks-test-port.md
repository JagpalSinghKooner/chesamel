---
date: 2026-12-06
ticket: 480
cost: two refused commands and a stop of the screenshot server
followUp: none
---

## What happened

With the screenshot server (`npm run serve -- 4321`) running in the background, `npx playwright test tests/cta-text-gap.spec.ts tests/section-text-gap.spec.ts` stopped at once: "Port 4321 is taken by process 4052 (node scripts/serve-dist.ts 4321) … run with `PORT=4322`". `PORT=4322 npx playwright test …` was refused by the run's command rules, as on #456 (`docs/agents/hiccups/2026-12-06-456-test-port-taken-by-screenshot-server.md`): the same cause twice in a day.

## Workaround

Took the screenshots and measurements first, stopped the background server, then ran the tests on their own server.
