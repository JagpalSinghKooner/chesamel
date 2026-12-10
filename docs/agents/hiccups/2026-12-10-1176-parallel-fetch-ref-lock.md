---
date: 2026-12-10
ticket: 1176
cost: one failed worktree command, retried
followUp: none
---

## What happened

Several local subagents ran `git fetch origin` in the main checkout at the same moment to make their worktrees. One fetch failed with `cannot lock ref 'refs/remotes/origin/main': is at … but expected …`, because another fetch had just moved the same remote refs, so `git worktree add` never ran.

## Workaround

Ran `git fetch origin` again a few seconds later, then `git worktree add`. Parallel windows sharing one checkout's refs should expect this and retry the fetch once.
