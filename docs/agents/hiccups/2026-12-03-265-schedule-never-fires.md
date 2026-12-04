---
date: 2026-12-03
ticket: 265
cost: no scheduled run ever fired: the review sweep (#219) missed every slot since 2 Dec 22:45 UTC, so #259's dropped review waited for a manual start (run 47170911650); Consolidation's 06:00 UTC check on 3 Dec never ran, holding #177's and #241's verification
followUp: #325
---

## What happened

`GET /actions/runs?event=schedule` returned `total_count: 0`: neither `review.yml` (`*/15 * * * *`) nor `consolidation.yml` (`0 6 * * *`) had ever fired a `schedule` run. Both cron lines were added by pull requests that `chesamel-bot[bot]` authored and merged itself (#225, #168). Disabling and re-enabling `review.yml` (18:01 UTC, 3 Dec) didn't help. Nothing reports it: no failed run, nothing in Policy insights.

## Cause (corrected 4 Dec)

The first guess, that a GitHub App last changed the cron, wasn't enough on its own: no run came for hours after the Project Manager merged #293 (20:14 UTC, 3 Dec). Then, on 4 Dec, the sweep fired once (10:17 UTC) in about 90 slots, and Consolidation fired at 14:40 UTC for its 06:07 slot, both as the Project Manager's account (`GET /actions/runs?event=schedule`). Consolidation has no Actions policy, so the default policy doesn't block `schedule`; policy 21861 was deleted. **GitHub's scheduler drops most of this repo's scheduled runs and delays the rest by hours** (GitHub's docs allow both under load; community reports since Aug 2026 match). Whether the GitHub App also blocked runs before #293 can't be told apart at that drop rate.

## Workaround

#265 changes both cron lines (the sweep to `7,22,37,52 * * * *`, Consolidation to `7 6 * * *`, both off the busy top of the hour) in a pull request the Project Manager merges by hand from their own account. AGENTS.md now says a `cron:` change is always merged that way, as a precaution. The fix is to stop relying on `schedule` for the sweep (#325).
