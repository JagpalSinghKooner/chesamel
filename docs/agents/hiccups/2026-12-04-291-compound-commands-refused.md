---
date: 2026-12-04
ticket: 291
cost: four refused commands, each re-run as smaller single commands
followUp: none
---

## What happened

Commands joining `npm ci` with a measuring script in a subshell, a `for` loop over `compare.py`, a heredoc, and a pipe through `cut` and `awk` were refused as "can't be checked before it runs" or needing approval, though each part on its own is allowed.

## Workaround

Ran each command on its own (or joined only with `&&`), and read files with the Read tool instead of `cut` and `awk`.
