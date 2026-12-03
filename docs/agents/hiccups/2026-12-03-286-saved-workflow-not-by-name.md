---
date: 2026-12-03
ticket: 286
cost: one failed call
followUp: none
---

## What happened

The window pulled `main` (which brought `.claude/workflows/overnight-tickets.js`, #280) in the same session that then ran it. Running it by name gave "Workflow "overnight-tickets" not found", since saved Workflows are listed when the session starts.

## Workaround

Run it by path: `Workflow({ scriptPath: "<repo>/.claude/workflows/overnight-tickets.js", args })`. A session started after the file is on `main` can run it by name.
