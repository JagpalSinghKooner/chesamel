---
date: 2026-12-10
ticket: 1219
cost: one retried command
followUp: none
---

## What happened

Making this ticket's worktree, `git fetch origin` failed with `cannot lock ref 'refs/remotes/origin/main': is at … but expected …`, because the local window's other parallel builds (ADR-0017) were fetching into the same repository at the same moment.

## Workaround

Fetched again a few seconds later, which worked, then added the worktree. A parallel build that fetches should retry a failed fetch once or twice before giving up.
