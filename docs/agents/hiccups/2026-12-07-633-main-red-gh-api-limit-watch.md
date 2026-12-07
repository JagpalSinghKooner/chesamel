---
date: 2026-12-07
ticket: 633
cost: about 5 minutes, and one more gate file touched than the ticket named
followUp: none
---

## What happened

`npx playwright test tests/site-agents- tests/policy-` on this branch printed `1490 passed, 2 failed, 5 skipped`; both failures were in `tests/site-agents-gh-api-limit.spec.ts` (`every job running gh on the job token is found` listed an unexpected `coordinator-watch.yml:watch`, and `coordinator-watch.yml:watch never installs the wait`). Neither came from this ticket's change to `coordinator-watch.yml` (only its `if:`): #632 (48bbe16) added `coordinator-watch.yml`, whose job runs `gh workflow run` on the job token, and #586 (351ac13), merged after it from a branch that predated it, added the check that every such job installs `.github/actions/gh-api-limit` first. Each was green on its own branch, so `main` carries both and the spec fails there. Unverified: that `main`'s own CI is red on this; the run rules give no way to read a run.

## Workaround

Since this pull request edits `coordinator-watch.yml` anyway, it adds the `gh-api-limit` step first, raises its `timeout-minutes` from 5 to 70 (the 60-minute wait plus 10, as the spec asks), lists the job in the spec, and points the watch spec's step check at the second step.
