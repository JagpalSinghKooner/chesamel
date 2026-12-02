---
date: 2026-12-02
ticket: 191
cost: one CI re-run, about 6 minutes
followUp: watch `tests/our-work.spec.ts` "works right to left"; if it flakes again, a ticket to make it wait for the slider to start
---

## What happened

On #191's pull request, which changes only run rules, a test and a hiccup file, test shard 2 failed on `tests/our-work.spec.ts:164` (Case Study slider, "works right to left, with its arrows pointing the reading way"): the counter read `""` where it expected `1 / 3`, as if the slider's script hadn't run yet. The review workflow's automatic re-run of the first red CI attempt passed.

## Workaround

None needed: the automatic re-run passed.
