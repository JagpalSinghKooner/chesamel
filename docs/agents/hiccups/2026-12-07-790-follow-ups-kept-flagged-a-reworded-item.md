---
date: 2026-12-07
ticket: 790
cost: a false needs-human stop on #790 and #804, cleared by hand
followUp: none
---

## What happened

A fix round on #804 kept its `## Follow-ups` item with the same `where` and `source` but widened its `what` (it also covered a verdict job failing after posting). `follow-ups-kept.ts` read the changed item as lost and added `needs-human` to the ticket and the pull request, which also turned auto-merge off.

## Workaround

The local window checked the body, commented that the item was kept, took `needs-human` off both and turned auto-merge back on.
