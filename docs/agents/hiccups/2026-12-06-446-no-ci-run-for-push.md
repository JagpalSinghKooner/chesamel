---
date: 2026-12-06
ticket: 446
cost: about 15 minutes and a wasted restart commit
followUp: none
---

## What happened

The pushes of 8462744 and 54575d3 to PR #571 started `Policy` and `Status issue` (`pull_request_target`) but no `CI` run (`pull_request`). The cause: PR #573 had merged and #571 now conflicted with `main` in `docs/agents/handoff.md`, and GitHub runs no `pull_request` workflow on a pull request with a merge conflict. With no run there is nothing to re-run.

## Workaround

Merged `main` in (the conflict resolved by hand), which started CI. Check `mergeable` first when a push gets no CI run.
