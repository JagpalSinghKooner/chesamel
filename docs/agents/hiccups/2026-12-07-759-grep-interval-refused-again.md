---
date: 2026-12-07
ticket: 759
cost: one refused call
followUp: none
---

## What happened

To look for a register row about Systango's photo sitting beside its text, a plain `grep -n -o -E ".{0,200}Systango.{0,40}(782|768px|beside|stack).{0,200}" docs/changes-from-live.md` was refused ("This command requires approval"), as on #579 and #728: the `{0,200}` interval and the alternation's `|` trip the runner's shape check.

## Workaround

The Grep tool with a pattern of its own and `-o`, which found no such row.
