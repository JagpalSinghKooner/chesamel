---
date: 2026-12-03
ticket: 285
cost: Two extra commands
followUp: none
---

## What happened

`git worktree add .worktrees/285-consolidation-hiccup-runs-2 -b 285-consolidation-hiccup-runs-2 origin/main` printed git's hint about setting the upstream (`git branch --set-upstream-to=origin/refs/heads/main`) and left the branch created (with `branch.<name>.remote origin` but no `merge`) and no worktree. Running the same command again failed with "a branch named '285-consolidation-hiccup-runs-2' already exists".

## Workaround

Added the worktree on the existing branch (`git worktree add .worktrees/285-consolidation-hiccup-runs-2 285-consolidation-hiccup-runs-2`), after checking the branch pointed at `origin/main` (`e4e8064`).
