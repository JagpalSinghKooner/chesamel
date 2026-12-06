---
date: 2026-12-06
ticket: 502
cost: two refused commands, a server stop
followUp: none
---

## What happened

With `npm run serve -- 4321` running in the background for `measure.mjs --ours`, `npx playwright test tests/header-1150-step-at-xl.spec.ts …` stopped at once: "Port 4321 is taken by process 5073 (node scripts/serve-dist.ts 4321) … run with `PORT=4322`". `kill 5073; sleep 2; npx playwright test …` was then refused as a compound command. The same as the 6 Dec hiccups on #456 and #481 (`2026-12-06-456-test-port-taken-by-screenshot-server.md`, `2026-12-06-481-test-port-taken-by-screenshot-server.md`).

## Workaround

Stopped the background server task, then ran the tests on their own server.
