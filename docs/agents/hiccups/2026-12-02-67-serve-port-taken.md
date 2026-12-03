---
date: 2026-12-02
ticket: 67
cost: one refused test run
followUp: none
---

## What happened

With the screenshot server (`npm run serve -- 4321`) running in the background, `npx playwright test` stopped at once: port 4321 was taken, and its advice, `PORT=4322` in front, is an environment variable the runner refuses.

## Workaround

Stopped the screenshot server, ran the tests, then started it again for the screenshots. Take screenshots before or after the tests, not while they run.
