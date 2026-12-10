---
date: 2026-12-09
ticket: 1131
cost: One fix round, and a needs-info stop on #1131
followUp: Question posted on #1131 (fix round 1 of #1196)
---

## What happened

The ticket's ADR-0019 section says every Slack record a check trusts moves to the new App. It also says only the `slack` job step reads that App's key. Several of those records are written outside that job: `slack-undone` by production-check.yml's `live` job, `pr-send-back` and `slack-preview` by `pr-check-apply.ts`, `slack-preview-reminded` by `slack-due.ts`, and the intake state by `coordinator-apply.ts` and others. So the two decisions clash. The review of #1196 said the `slack` job writes `slack-undone`, but it doesn't.

## Workaround

Asked the Project Manager which decision wins, with options and a recommendation. The press records already moved stay as they are until the answer.
