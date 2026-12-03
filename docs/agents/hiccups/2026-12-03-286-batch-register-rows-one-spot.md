---
date: 2026-12-03
ticket: 286
cost: about 10 minutes, and it would have cost a Keychain prompt per workflow pull request
followUp: none
---

## What happened

The "Batch 286-292" window built six tickets in parallel worktrees (#286, #292, #272, #285, #287, #268). Every build added its process row at the end of the last table in `docs/changes-from-live.md`, and two pairs added a paragraph at the same spot in `docs/agents/handoff.md`. `git merge-tree --write-tree` showed every pair of branches conflicting. Merged one after another, each later pull request would have needed `main` merged in, and four of them change `.github/workflows/`, which `chesamel-bot` can't push, so each would have needed another `--maintainer` push.

## Workaround

Before any push, each branch's row was moved after a different existing row (and each shared paragraph to its own spot), the unpushed workflow branches were rebased on `main`, and a pairwise `git merge-tree` check showed no conflicts. A batch's spec should name a different anchor row for each ticket up front.
