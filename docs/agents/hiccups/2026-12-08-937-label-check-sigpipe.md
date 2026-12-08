---
date: 2026-12-08
ticket: 937
cost: one red CI run on #934; risk of auto-merge turning on for a blocked run
followUp: "Fixed in #937"
---

## What happened

`tests/site-agents-auto-merge-needs-info.spec.ts` failed once on #934, which didn't touch the step it tests. The "Turn on auto-merge" step in `role-developer.yml`, `role-content-writer.yml` and `role-seo-specialist.yml` runs under `bash -eo pipefail` and tested the labels as `printf … | grep -Fxq -e needs-human -e needs-info`. `grep -q` exits at its first match; when `printf` was still writing, it died of SIGPIPE, pipefail failed the pipeline, the `if` read false and the step went on to `gh pr merge`. That is likeliest when the stop label comes early (on the pull request), the case that failed.

## Fix

The step gives grep the labels as a here-string (`grep -Fxq … <<<"$pr_labels"$'\n'"$ticket_labels"`), so no writer can be killed. The check also fails closed now: only grep's "no match" (exit 1) turns auto-merge on, and a grep error (exit 2) keeps it off with a warning, where before it read as "not blocked". `tests/site-agents-auto-merge-sigpipe.spec.ts` makes the race certain (a stop label first, then more labels than a pipe buffer holds) checks no pipe feeds that grep, and checks a grep that exits 2 keeps auto-merge off.
