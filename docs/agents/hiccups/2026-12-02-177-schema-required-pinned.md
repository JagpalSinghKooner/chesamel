---
date: 2026-12-02
ticket: 177
cost: A design constraint, no lost time
followUp: none
---

## What happened

`tests/site-agents-consolidation.spec.ts` pins the output schema's `required` list to exactly `outcome`, `summary`, `lessons` and `flagged`, and existing tests may not be changed, so #177's new `repeats` field couldn't be made required.

## Workaround

`repeats` is optional in the schema and in `parseOutput` (none when left out); `run-consolidation.md` tells the model to always send it, an empty list when there are none.
