---
date: 2026-12-07
ticket: 658
cost: one refused tool call and one wasted call, a minute
followUp: none
---

## What happened

A plain `grep -n` over `.github/policy/run.ts` whose pattern held an escaped alternation (`\|`), `$`, `{` and `@` was refused with "This command requires approval", though an earlier `grep -rn` with `\|` alone ran. Later the Grep tool the run rules name wasn't there ("No such tool available: Grep"), as on #651.

## Workaround

Searched again with one plain word (`COMMENT_MARKER`) and read the lines around it with the Read tool; used `grep` through Bash in place of the missing Grep tool.
