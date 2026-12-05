---
date: 2026-12-05
ticket: 365
cost: 9 refused commands in run 47438315393, part of its 98 turns (over the Designer's 80-turn cap, so needs-human)
followUp: none
---

## What happened

The Designer called `node /home/runner/…/scripts/measure-live/text.mjs` by its absolute path. The allow rule matches only `node scripts/measure-live/…`, so it was refused, and the run spent turns retrying.

## Workaround

None in the run. Restarted on the Project Manager's answer of 5 Dec (Decider window). Unverified: whether #416's "one plain command per call" rule text should also say "relative paths only".
