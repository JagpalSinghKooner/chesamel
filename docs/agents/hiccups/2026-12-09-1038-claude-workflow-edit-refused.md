---
date: 2026-12-09
ticket: 1038
cost: one refused edit; the change was left for a follow-up
followUp: a parked harness-developer follow-up in #1038's pull request
---

## What happened

The Harness Developer, on GitHub Actions, tried to change `.claude/workflows/overnight-tickets.js` so its worktree rule runs `node scripts/worktree-setup.mjs` first. The Edit tool refused it: "Claude requested permissions to edit .claude/workflows/overnight-tickets.js which is a sensitive file", although `.claude/**` is in the Role's scope (`site-agents/scopes.json`).

## Workaround

Left that file as it is (it already says `npm ci --os=darwin`, never a linked `node_modules`, so it doesn't contradict the new script) and listed the change as a follow-up.
