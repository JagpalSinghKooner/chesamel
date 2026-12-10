---
date: 2026-12-10
ticket: 1164
cost: one whole build run and a needs-human stop before the restart
followUp: none (#1228 took the sandbox out)
---

## What happened

The first build run of #1164 couldn't run any shell command. Each one failed with `apply-seccomp: write /proc/self/setgroups (nested userns is capability-restricted ...)`, because the command sandbox #1162 added couldn't start on GitHub's runner. The run stopped with `needs-human` before building anything (the ticket's comments of 10 Dec 2026, 05:47).

## Workaround

None in the run. #1228 ("Undo the model sandbox (#1221)", the head of `main` this run started from, per `git log`) took the sandbox out, and the restart built the ticket.
