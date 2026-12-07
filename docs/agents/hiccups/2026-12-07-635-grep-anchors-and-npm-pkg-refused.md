---
date: 2026-12-07
ticket: 635
cost: two refused commands, a few minutes
followUp: none
---

## What happened

The session had no Grep tool, so the Harness Developer searched with one plain `grep` per call, as the run rules allow. A `grep -n` on `.github/workflows/consolidation.yml` whose pattern held `^` and `$` anchors (to list its job names) was refused ("This command requires approval"), though plain `grep` patterns ran. `npm pkg get scripts`, to read the npm scripts, was refused the same way.

## Workaround

Read `.github/workflows/consolidation.yml` and `package.json` whole with the Read tool.
