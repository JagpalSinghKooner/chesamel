---
date: 2026-12-08
ticket: 904
cost: four extra reads at the start of the run
followUp: none
---

## What happened

`.site-agent/context.md` (1,089 lines, about 71,000 tokens) is over the Read tool's 25,000-token cap. The first Read showed lines 1 to 325 only, and Reads of the next 400 and then 310 lines were each refused as too large. The ticket sits at line 563, after Company Knowledge, the Role, its Lessons and the whole of `docs/agents/handoff.md`, and the parent's comments and handoffs follow it.

## Workaround

A Grep for the file's headings to find where the ticket starts, then Reads of 160 and 250 lines. The same cap was logged on #921, #952, #953 and #981 the same day.
