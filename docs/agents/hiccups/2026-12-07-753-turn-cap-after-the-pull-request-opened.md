---
date: 2026-12-07
ticket: 753
cost: a needs-human stop on finished work
followUp: none
---

## What happened

#753's run (the spacing conversion, 89 files) used 387 turns, over the 300-turn cap, after it had already opened #816 and checked its work. The cap added `needs-human` to the ticket, which also kept #816 from merging by itself, though #816 then passed `Agent review` with every measurement matching.

## Workaround

The local window took `needs-human` off after the review and approval, and merged #816. Large conversion tickets may need a higher cap or a split.
