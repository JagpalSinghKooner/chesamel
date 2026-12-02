---
date: 2026-12-02
ticket: 175
cost: a minute; nothing lost
followUp: none
---

## What happened

A local window ran a bare `git stash` in its worktree by mistake, although the stash stack is shared by every worktree and session.

## Workaround

Found its own entry by SHA in `git stash list`, applied it by SHA and dropped exactly that entry; the stack was otherwise empty. Use a temporary commit instead of the stash.
