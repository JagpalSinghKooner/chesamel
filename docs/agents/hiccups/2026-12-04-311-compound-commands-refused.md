---
date: 2026-12-04
ticket: 311
cost: three refused commands and a stopped screenshot server
followUp: none
---

## What happened

Three shell commands were refused for approval while building ticket 311, each because it chained a step the run's allow rules don't cover: a `python3 -` heredoc to edit `scripts/measure-live/args.mjs`, `git status && … || npm ci; node scripts/measure-live/motion.mjs …; grep …`, and `node scripts/measure-live/motion.mjs … && sed -n … out/live/careers_390_motion.txt` (a `sed` reading a file inside the checkout needs approval). Later, `npx playwright test tests/measure-live-click-chain.spec.ts` stopped at once because `npm run serve -- 4321`, started to measure our build, still held port 4321.

## Workaround

Edited files with the editor tool, ran each allowed command on its own and read output files with the file reader instead of `sed`. Stopped the background server before running the tests.
