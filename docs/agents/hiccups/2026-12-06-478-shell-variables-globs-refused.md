---
date: 2026-12-06
ticket: 478
cost: five refused commands, a few minutes
followUp: none
---

## What happened

In the Developer's run on GitHub Actions, the shell guard refused commands whose parts were each allowed: any command holding `$(…)`, `$f` or `$?` ("A variable in this command can't be checked before it runs"), a `for w in …; do … $w …; done` loop, `cd <repo>; git checkout -b …` ("changes directory before running a version-control command"), and a `cp` with a `*` glob ("Glob patterns are not allowed in write operations"). The screenshot steps joined with `&&` (fetch, worktree, mkdir, cp, add, commit, push) were refused as one command, so none of them ran and a later `git add` found no folder.

## Workaround

Wrote every path out in full, ran `git -C <repo> …` instead of `cd` before git, and ran each screenshot step as its own command.
