---
date: 2026-12-05
ticket: 405
cost: one comment edit
followUp: none
---

## What happened

The Decider window posted the Project Manager's answer on #405 with `gh issue comment --body "…"`, and an escaped quote inside the double-quoted body left a stray `")` in the posted text.

## Workaround

Edited the comment with `--edit-last --body-file`. Posting long comments from a file avoids it.
