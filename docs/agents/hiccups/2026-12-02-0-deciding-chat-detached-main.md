---
date: 2026-12-02
ticket: 0
cost: another window's question and a fix of the main checkout
followUp: none
---

## What happened

The autonomy Deciding chat (ADR-0010) meant to read main's files with `git show origin/main:<path>`, but chained a `git checkout origin/main --` in the main checkout. That left `~/Desktop/Chesamel` in detached HEAD. The #156 window noticed and asked.

## Workaround

The #156 window put the checkout back on `main`. The chat then wrote only in `.worktrees/autonomy-grill`. Read main's files with `git show origin/main:<path>` on its own, never with a checkout.
