---
date: 2026-12-10
ticket: 1225
cost: one test run moved to the background past the 2-minute tool limit, and a site build on every engine-only run
followUp: none
---

## What happened

Running only engine specs (`npx playwright test tests/site-agents-awaiting-pm.spec.ts`) still built and served the whole site first, because `playwright.config.ts` skips its web server only when `NO_WEB_SERVER=1` is set. A builder run can't set it: `NO_WEB_SERVER=1 npx playwright test …` is a shell variable prefix, which the one-command rule (#416) doesn't allow, and the runner asked for approval instead of running it. The first run passed the tool's 2-minute limit and went to the background.

## Workaround

Ran the specs with the plain command and a longer tool timeout, letting each run build the site (the full `tests/site-agents-` and `tests/policy-` run took 2.9 minutes of tests after the build).
