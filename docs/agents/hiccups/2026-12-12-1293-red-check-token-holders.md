---
date: 2026-12-12
ticket: 1293
cost: A second fix round: Build and test went red on pull request #1365's 763a7ec, from a spec the build run never ran
followUp: Fixed in this ticket's pull request (the spec expects the revert step for the Harness Developer's workflow)
---

## What happened

`tests/site-agents-red-check.spec.ts` lists, for every builder workflow, the work job's steps that hold `github.token`, and expected exactly `guard`, `context` and `claude`. The new no-model `revert` step in `role-harness-developer.yml` passes the same read-only token as `GITHUB_TOKEN` (to read the undo ticket and the press record), so shard 1 failed with `revert` received between `context` and `claude` (quoted in the fix round's context file). The build run and fix round 1 chose specs that name the changed files, and this spec reads the workflow only through a loop over file names, so it was never run before CI.

## Fixed

The spec now expects `revert` for `role-harness-developer.yml` alone; the three other builders are unchanged, and only `context` still gets the token as `JOB_TOKEN`. Before pushing a change to a builder workflow, grep `tests/` for `role-harness-developer.yml` (and `BUILDERS`) to find specs that read it in a loop.
