---
date: 2026-12-12
ticket: 1167
cost: two red local specs and one reinstall while building #1167 in a local window
followUp: none
---

## What happened

The local window building #1167 linked the worktree's `node_modules` to the main checkout's to save the install, against `docs/agents/local-windows.md` (#1038). `tests/site-agents-worktree-setup.spec.ts` ("this checkout's own install matches its lockfile") and `tests/site-agents-typecheck.spec.ts` then failed locally; the change itself was fine.

## Workaround

Removed the link and ran `node scripts/worktree-setup.mjs`, which installed from the lockfile; both specs passed. Run the script first in every worktree, as the docs say.
