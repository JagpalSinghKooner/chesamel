---
date: 2026-12-12
ticket: 1297
cost: about 2 minutes, and a red run read late
followUp: none
---

## What happened

The first `npx playwright test tests/site-agents-slack-self-test.spec.ts` of the run, before the module it tests existed, ran past the Bash tool's 2-minute default and was moved to the background. It then failed at once on the missing import ("Cannot find module …/slack-self-test.ts", "No tests found"), so the 2 minutes went before any test loaded. Later runs of 19 to 23 engine specs finished in about 30 seconds each. Unverified: the first run's time was Playwright starting cold on the runner. Separately, the new spec's "no `cron:` line" check first failed on the workflow's own comment, which said "Never a `cron:` line".

## Workaround

Wrote the module while the background run finished, then ran every later spec through `node scripts/keep-log.mjs` or with a 10-minute timeout. Reworded the comment to "Never a `schedule` trigger".
