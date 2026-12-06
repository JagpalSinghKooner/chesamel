---
date: 2026-12-06
ticket: 482
cost: five refused commands, each rerun as a plainer command
followUp: none
---

## What happened

The run's command rules refused shell commands they couldn't check in advance: a `for` loop over pages and widths to run `compare.py` ("A for or select loop in this command can't be checked before it runs"), a loop using a shell variable in a `grep` ("A variable in this command can't be checked before it runs"), an `awk` filter, and two chains of `npm run build`, `measure.mjs` and `grep` with output redirected to files ("contains multiple operations"). The same cause as #478 (`docs/agents/hiccups/2026-12-06-478-shell-variables-globs-refused.md`).

## Workaround

Wrote each command out in full (six `compare.py` calls in one line joined by `;`, one `grep` per pattern) and read files with the Read tool instead of `awk`.
