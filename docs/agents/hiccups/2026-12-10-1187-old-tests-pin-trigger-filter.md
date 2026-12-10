---
date: 2026-12-10
ticket: 1187
cost: two existing tests left red, waiting for a decision
followUp: none
---

## What happened

#1187 makes the Harness Developer's push job refuse a new write grant in any workflow file, whatever its triggers. Two tests in `tests/site-agents-harness-push-workflows.spec.ts` pin the old trigger filter, so they fail on the change: `pull_request_target and workflow_dispatch only files are ignored` (a new `workflow_dispatch` or `pull_request_target` file with `contents: write` expected to pass) and `a bundle that leaves main's grants as they are passes` (its bundle adds `contents: write` to a `workflow_dispatch`-only file and expects no refusal). The local build may not edit an existing test.

## Workaround

None in the build: the new behaviour is in `tests/site-agents-harness-push-any-grant.spec.ts`, and the two old tests are named in the pull request for whoever may change existing tests to update (the first now expects a refusal; the second's bundle should leave `dispatch.yml`'s grants as they are).
