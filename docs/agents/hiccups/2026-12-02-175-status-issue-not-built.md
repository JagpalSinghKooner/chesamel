---
date: 2026-12-02
ticket: 175
cost: one question to the Project Manager before the work could be shaped
followUp: answered on #175 (Q1); a line added to #77's Settled decisions
---

## What happened

#175's criterion "#77 shows production's state" assumed the status issue existed, but #77 is still open: there is no `status.yml` and no pinned issue. The ticket was marked ready while one of its criteria depended on unbuilt work it didn't list as a blocker.

## Workaround

The Project Manager chose to hand it to #77: #175 exports `productionSection()` (tested) and #77's Settled decisions now say to show it.
