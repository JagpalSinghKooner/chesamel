---
date: 2026-12-04
ticket: 310
cost: three pull requests escalated to the Project Manager, each needing a manual restart
followUp: "#322"
---

## What happened

The Claude subscription hit its 5-hour limit at 21:19 UTC on 3 Dec (`You've hit your 5-hour limit · resets 10:40pm (UTC)` in the execution log). Three `Agent review` runs in a row (#305, #320, #304) ended with `--json-schema was provided but Claude did not return structured_output`, and the verdict job labelled each pull request `needs-human` as "The review run failed". Nothing was wrong with the pull requests.

## Workaround

The Project Manager removes `needs-human` once the limit has reset, which restarts the review. #322 asks whether a usage limit should wait for the reset instead.
