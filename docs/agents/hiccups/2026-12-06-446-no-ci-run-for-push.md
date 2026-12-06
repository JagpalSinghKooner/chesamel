---
date: 2026-12-06
ticket: 446
cost: about 5 minutes and one restart commit
followUp: none
---

## What happened

The push of 8462744 to PR #571 (07:06 UTC) started `Policy` and `Status issue` (`pull_request_target`) but no `CI` run (`pull_request`): `GET /actions/runs?head_sha=8462744…` listed only those two, 5 minutes later. The two earlier pushes to the same branch, with the same kinds of files, each got their CI run. With no run there is nothing to re-run.

## Workaround

This file was pushed as a new commit to start CI.
