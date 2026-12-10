---
date: 2026-12-10
ticket: 1249
cost: one extra test run
followUp: none
---

## What happened

`tests/site-agents-slack-records.spec.ts`'s "only the slack job's scripts call postRecord" finds callers by the text `postRecord(` anywhere in a `.github/agents/*.ts` file, comments included. A doc comment in `slack-pm-close-pause.ts` that named "`postRecord()`" made that rules file, which posts nothing, count as a caller, and the test failed.

## Workaround

Name the function without its brackets in a comment (`slack-records.ts postRecord`) in any file that doesn't call it. The new real caller, `slack-pm-close-pause-run.ts`, was added to the test's list.
