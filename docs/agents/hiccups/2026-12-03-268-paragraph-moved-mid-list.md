---
date: 2026-12-03
ticket: 268
cost: two Agent review send-backs (#298 on b4eee63, #301 on a9fdaec) and two more review rounds
followUp: none
---

## What happened

Moving a handoff paragraph to stop merge conflicts (see `2026-12-03-286-batch-register-rows-one-spot.md`), a script inserted it right after another paragraph. Both times that paragraph ended with a colon ("A separate apply job validates the answer and then:", "While it is open:"), so the new paragraph split a sentence from its own bullet list. `Agent review` sent both back.

## Workaround

Each paragraph was moved below the list it had split. A paragraph anchored "after X" must go after X's whole block, its list included, not after X's first line.
