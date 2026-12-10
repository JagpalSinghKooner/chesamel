---
date: 2026-12-10
ticket: 1177
cost: about two minutes, one command moved to the background
followUp: none
---

## What happened

To read `.github/agents/run-coordinator.md`'s long lines (the Grep tool omits them), a plain `grep -n -o "^.\{0,2500\}"` on that one file ran past the Bash tool's 120-second limit and was moved to the background. The same pattern with a bound of 200 or 250, through the Grep tool, returns at once.

## Workaround

Read the file with the Read tool and an `offset` and `limit` instead, which shows the long lines whole. Keep a `{0,n}` bound small (a few hundred) when matching long lines with grep.
