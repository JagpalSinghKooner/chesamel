---
date: 2026-12-06
ticket: 481
cost: one refused command, a server stop and restart
followUp: none
---

## What happened

With `npm run serve -- 4321` running in the background, `npx playwright test tests/pillar-where-text-gap.spec.ts …` stopped at once: "Port 4321 is taken by process 4147 (node scripts/serve-dist.ts 4321) … run with `PORT=4322`". The suggested `PORT=4322 npx playwright test …` was refused by the run's command rules, which never match a command with a variable in front. This is the same as the 6 Dec hiccup on #456 (`2026-12-06-456-test-port-taken-by-screenshot-server.md`) and several earlier ones on the serve port.

## Workaround

Stopped the server, ran the tests on their own server, then started the server again for `measure.mjs --ours` and `shots.mjs --ours`.
