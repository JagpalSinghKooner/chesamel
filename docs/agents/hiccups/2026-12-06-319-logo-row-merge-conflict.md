---
date: 2026-12-06
ticket: 319
cost: a merge conflict in the register, about 5 minutes
followUp: none
---

## What happened

Merging `main` into `319-header-interactions` (mode `rebase`) conflicted in `docs/changes-from-live.md`. This branch had rewritten the dark-look logo row to say live's logo stays white (`filter: none`) after the breadcrumb flip, from a Playwright probe for #319. Meanwhile `main` (#396, PR #491) removed that row as matching live, from `motion.mjs --select=body /what-we-do/`, which saw live's logo fade to `brightness(0)` at the flip, with `tests/header-logo-breadcrumb-flip.spec.ts` checking ours.

## Workaround

The merge keeps both sides' removals: this branch's two #87 rows (settled by #319) and `main`'s removal of the logo row. The two measurements of live disagree; the pull request body's logo follow-up item still names that row, so the next fix round should reconcile it with #396.
