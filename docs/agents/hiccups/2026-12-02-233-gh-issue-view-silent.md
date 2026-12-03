---
date: 2026-12-02
ticket: 233
cost: two extra commands at the start of the run
followUp: none
---

## What happened

`gh issue view 233 --comments`, run with the bot's App token in `GH_TOKEN`, printed nothing at all and exited cleanly, so the ticket looked empty. The token itself was fine.

## Workaround

Read the ticket and its comments through `gh api repos/<owner>/<repo>/issues/233` and `.../comments` with `--jq` instead, which worked with the same token.
