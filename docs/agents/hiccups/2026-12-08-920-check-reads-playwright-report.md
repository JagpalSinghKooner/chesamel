---
date: 2026-12-08
ticket: 920
cost: one `npm run check` printed 13.1 MB, mostly warnings from Playwright's HTML report, and its result had to be found with a search of the saved output
followUp: none
---

## What happened

In #920's build run, `npx playwright test tests/site-agents-slack-intake.spec.ts` failed one test, so Playwright wrote its HTML report to `playwright-report/`. The next `npm run check` (`astro check`) read that folder too: its result line said `Result (603 files)` and its output was 13.1 MB, mostly `ts(6133)` warnings from `playwright-report/trace/sw.bundle.js`. Claude Code saved the output to a file, and the result (`0 errors`) had to be found with a search of it. After a later test run passed, `npm run check` read 595 files and printed a few lines. Unverified: that this was because the passing run's report held no trace viewer.

## Workaround

Run `npm run check` after a passing test run, or read only its `Result` lines with the Grep tool.
