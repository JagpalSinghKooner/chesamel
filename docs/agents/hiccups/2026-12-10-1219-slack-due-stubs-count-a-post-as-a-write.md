---
date: 2026-12-10
ticket: 1219
cost: one failed local test run and a rewrite of one Slack read
followUp: none
---

## What happened

Adding a read of `#web-pm`'s history to `slack-due.ts` (the sweep that takes stale Approve buttons off) failed three tests in `tests/site-agents-slack-running-late.spec.ts`. They check that a run writes nothing by asserting no call other than a GET was made, Slack's included, and `slackForm()` in `slack.ts` sends every Web API method as a POST, reads too.

## Workaround

`slack-pm-buttons.ts` reads `conversations.history` by GET with a query string, Slack's preferred method for that read, so the existing tests stay as they are. A later read added to `slack-due.ts` through `slackForm()` would fail those tests the same way: read by GET, or the tests need a change the Project Manager approves.
