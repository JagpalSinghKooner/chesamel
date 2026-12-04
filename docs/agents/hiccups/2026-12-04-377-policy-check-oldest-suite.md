---
date: 2026-12-04
ticket: 377
cost: pull requests #364 and #375 blocked with every required check green and the Project Manager's approval, which neither a re-run of the policy nor a fresh approval cleared
followUp: "#377"
---

## What happened

On 4 Dec 2026 #364 (ticket #271) and #375 (ticket #335) had all five required checks green (`Policy check` SUCCESS through GraphQL's `isRequired`) and the Project Manager's approval, yet GitHub kept them `BLOCKED`: "Policy check: Expected, waiting for status to be reported".

`.github/policy/run.ts` posted `Policy check` through the Checks API with the job's GITHUB_TOKEN, and GitHub files an API-created check run into the commit's oldest GitHub Actions check suite, whichever workflow owns it. On both commits that suite was `status.yml`'s (`Status issue`, `pull_request_target`: run 47423173491 on 9875f3f, run 47428869125 on 2db3f99), which fires more than once when a pull request opens (opened and labeled together), so it ended `skipped` or `cancelled`. The merge box ignores a check filed in such a suite.

The third time: #110 (a second `pull_request_target` run made the suite stale) and #310 (a `dismissed` review run took the oldest suite) each trimmed workflow events to dodge it, and any workflow on pull request events could bring it back.

## Fix

#377: `Policy check` is posted with `chesamel-bot`'s App token, as `Agent review` is, so it sits in the App's own check suite, which no workflow run can cancel or make stale. The ruleset requires it from `chesamel-bot` (integration 5983779). The key stays on `main`: `policy.yml` posts on `pull_request_target` and on `workflow_dispatch`; an approval's `pull_request_review` run only dispatches `policy.yml` on `main`, as `production-hold.yml` now does for every open pull request.
