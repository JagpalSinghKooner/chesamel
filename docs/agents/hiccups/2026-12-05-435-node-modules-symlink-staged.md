---
date: 2026-12-05
ticket: 435
cost: none, caught before the commit
followUp: none
---

## What happened

In a worktree, `node_modules` was linked to the main checkout's (`ln -s ../../node_modules node_modules`) to run the tests. `git add -A` then staged the link: `.gitignore`'s `node_modules/` (with the slash) matches only a directory, and a symbolic link is a file to git.

## Workaround

`git rm --cached node_modules`, and stage files by name. Adding `/node_modules` to the repository's `.git/info/exclude` keeps it out for every worktree.
