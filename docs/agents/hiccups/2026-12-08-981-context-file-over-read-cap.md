---
date: 2026-12-08
ticket: 981
cost: three extra reads at the start of the run
followUp: none
---

## What happened

`.site-agent/context.md` (524 lines, about 45,500 tokens) is over the Read tool's 25,000-token cap, so the first Read showed lines 1 to 244 only, and a second Read of the rest was refused as too large too; the ticket itself sits at the very end, after Company Knowledge, the Role and the whole of `docs/agents/handoff.md`.

## Workaround

Read the file in three parts with `offset` and `limit`, after a Grep for its headings to find where the ticket starts. The same cap was logged on #921, #952 and #953 the same day.
