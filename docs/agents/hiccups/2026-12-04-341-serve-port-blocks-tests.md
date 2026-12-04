---
date: 2026-12-04
ticket: 341
cost: one failed test command and a stop of the background server, a minute or two
followUp: none
---

## What happened

With the screenshot server (`npm run serve -- 4321`) still running in the background after measuring with `--ours`, `npx playwright test tests/open-role-meta-phone.spec.ts …` stopped at once: "Port 4321 is taken by process 3833 (node scripts/serve-dist.ts 4321), so the tests can't start their own server on it. It is never reused or stopped: run with `PORT=4322`". A command with a variable in front is outside the Developer's commands, so the suggested fix can't be used. The same thing happened on #357 (`docs/agents/hiccups/2026-12-04-357-serve-port-blocks-tests.md`).

## Workaround

Stopped the background server, then ran the tests. The run rules could say to stop the screenshot server before running Playwright, or the test config could reuse a server already serving `dist/` on 4321.
