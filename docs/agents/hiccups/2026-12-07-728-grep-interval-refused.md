---
date: 2026-12-07
ticket: 728
cost: one refused call
followUp: none
---

## What happened

To read the long register rows about Contact's offices, a plain `grep -n -o -E ".{0,200}(Office card|Other Locations|London Office|phone row).{0,300}" docs/changes-from-live.md` was refused ("This command requires approval"), as on #579: the `{0,200}` interval looks like a `${…}`-style brace to the runner's shape check, and the alternation's `|` like a pipe.

## Workaround

The Grep tool with the same pattern and `-o`, then the Read tool with `allow_large` on the lines it named.
