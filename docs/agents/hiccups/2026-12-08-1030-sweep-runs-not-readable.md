---
date: 2026-12-08
ticket: 1030
cost: The cause of the 8 Dec wait could be worked out from the code only, not checked against the runs
followUp: none
---

## What happened

The ticket asks why six pull requests kept a "didn't run" `Agent review` for about 90 minutes on 8 Dec, from the runs of that evening. The Harness Developer may not read runs, logs or check runs (`gh api`, `gh run view` are refused by its run rules), so it couldn't see which sweeps fired, what each decided, or whether a `workflow_run` was dropped. The test that would have shown the 10-minute wait in action, an existing script test that ran the sweep on a red first attempt inside the grace, also made the first version of the fix sleep 10 minutes, which cost one stopped test run.

## Workaround

Traced the paths in `review-sweep.ts`, `review-rules.ts` and `review.yml` instead: the sweep's own wake (the CI finish) is always inside its 10-minute grace, and the two sweeps used different concurrency groups. Fixed both and wrote "Unverified:" on what the runs would show. The extra look was narrowed to heads that would be reviewed, so a red first attempt still makes no sweep wait.
