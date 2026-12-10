---
date: 2026-12-10
ticket: 1248
cost: a few minutes of tracing, and one failed spec run
followUp: none
---

## What happened

The ticket said only that `chesamel-records` opens the undo ticket. But the dispatcher's fill, the Role's context script and the Reviewer's context script start or read only tickets that the Project Manager or `chesamel-bot` wrote (`isTrusted()`). So an undo ticket opened by `chesamel-records` would have sat in `ready-for-agent` forever. Separately, a code comment naming `postRecord()` in `slack-undo.ts` made the records spec's "only the slack job's scripts call postRecord" test count that file as a caller.

## Workaround

Added `isTrustedTicket()` in `engine.ts`: a ticket is also trusted when `chesamel-records` opened it and its first line is the `slack-undo` marker. The dispatcher, `context.ts`, `review-context.ts` and the status issue use it. The comment was reworded so it no longer names the function.
