---
date: 2026-12-01
ticket: 81
cost: one false alarm while watching #149
followUp: none
---

## What happened

A local watcher found #149's pull request with `gh pr list --search "Ticket: #149 in:body"`, which matched #154 because its body mentions #149.

## Workaround

Find an agent's pull request by its `<n>-` branch, as `ticketOf` does, not by a body search.
