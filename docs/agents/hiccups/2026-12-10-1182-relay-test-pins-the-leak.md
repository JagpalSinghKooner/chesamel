---
date: 2026-12-10
ticket: 1182
cost: one existing test left red, for the Project Manager to change
followUp: none
---

## What happened

Taking the message out of the `slack` job's run summary (`slackSummary()` in `.github/agents/slack-rules.ts`) fails `tests/site-agents-slack-relay.spec.ts`'s "the run summary keeps the message as data, in a fence longer than any backticks in it", which pins the very leak #1182 removes. The local build window may not change an existing test.

## Workaround

The new `tests/site-agents-slack-summary-no-words.spec.ts` checks the opposite. The old test has to be deleted, or turned into a check that the summary holds no words, in the same pull request before it can go green.
