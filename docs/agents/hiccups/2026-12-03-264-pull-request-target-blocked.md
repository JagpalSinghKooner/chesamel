---
date: 2026-12-03
ticket: 264
cost: about 19 hours with no new ticket started, merges never reaching the dispatcher, and no Policy check on new pull requests
followUp: "Fixed in #264; scheduled workflows never firing is #265"
---

## What happened

From 2 Dec, 22:45 UTC, GitHub's new default policy blocked `pull_request_target` on public repositories, so every such run of `forwarder.yml`, `policy.yml` and `status.yml` ended in `startup_failure` with 0 jobs and no error in the API. It looked like a workflow-file bug because it began minutes after #224 and #225 merged, but `forwarder.yml` hadn't changed. Only the run page's annotation (signed in) and Settings > Actions > Policy insights named the cause.

## Workaround

Three repository Actions policies (one per workflow, listing its events, copied in `.github/actions-policies.json`), then one `merged` dispatch for the one missed agent merge (#240). A `startup_failure` with 0 jobs on one event only: check Policy insights first.
