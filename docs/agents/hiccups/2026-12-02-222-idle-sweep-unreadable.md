---
date: 2026-12-02
ticket: 222
cost: the overnight build stopped at needs-info; nothing was committed
followUp: the question in this ticket's needs-info result
---

## What happened

The ticket settles that `status.yml` skips a scheduled `Agent review` run "that started no review", but a `workflow_run` event carries no sign of what the sweep did: the run's title is fixed when it starts and its conclusion is `success` either way. Telling an idle sweep from a busy one needs either a change to the sweep or an API read, which takes the runner the ticket wants to save. Separately, the first `git fetch` failed with `cannot lock ref 'refs/remotes/origin/main'` because another window fetched at the same moment.

## Workaround

Stopped and asked which mechanism to use. Re-ran the fetch a few seconds later, which worked.
