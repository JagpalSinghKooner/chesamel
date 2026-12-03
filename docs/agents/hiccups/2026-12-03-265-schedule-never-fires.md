---
date: 2026-12-03
ticket: 265
cost: no scheduled run ever fired: the review sweep (#219) missed every slot since 2 Dec 22:45 UTC, so #259's dropped review waited for a manual start (run 47170911650); Consolidation's 06:00 UTC check on 3 Dec never ran, holding #177's and #241's verification
followUp: fixed in #265
---

## What happened

`GET /actions/runs?event=schedule` returned `total_count: 0`: neither `review.yml` (`*/15 * * * *`) nor `consolidation.yml` (`0 6 * * *`) had ever fired a `schedule` run. Both cron lines were added by pull requests that `chesamel-bot[bot]` authored and merged itself (#225, #168). GitHub ties a scheduled workflow to the account that last changed its `cron:` line, and a GitHub App can't be that account, so nothing was ever scheduled. Disabling and re-enabling `review.yml` (18:01 UTC, 3 Dec) didn't help, because it doesn't change who last touched the cron. Nothing reports it: no failed run, nothing in Policy insights.

## Workaround

#265 changes both cron lines (the sweep to `7,22,37,52 * * * *`, Consolidation to `7 6 * * *`, both off the busy top of the hour) in a pull request the Project Manager merges by hand from their own account. AGENTS.md now says a `cron:` change is always merged that way.
