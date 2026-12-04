---
date: 2026-12-04
ticket: 315
cost: one switch to Chrome
followUp: none
---

## What happened

Starting #315's manual Production check as `chesamel-bot` (`gh workflow run production-check.yml --ref main`) was refused: `HTTP 403: Resource not accessible by integration` on `POST /actions/workflows/438538971/dispatches`, 4 Dec 2026 at 18:47 UTC. The App token can't dispatch a workflow, as it can't re-run one (`docs/agents/overnight.md`).

## Workaround

Start it from the Project Manager's account in Chrome (Actions, Production check, Run workflow), as #315 itself describes: run 47401566840.
