---
date: 2026-12-04
ticket: 358
cost: four refused commands and a few minutes
followUp: none
---

## What happened

Commands joined with `;`, `&&` or `|` were refused as needing approval when one part wasn't on the run's list (`sed -n`, `tail`, `python3 -` with a heredoc, a `$?` echo), though each allowed part would have run on its own. A `npm run build > /dev/null 2>&1; echo $?` was refused because a variable couldn't be checked.

## Workaround

Ran each command on its own, read files with the Read tool and edited with the Edit tool.
