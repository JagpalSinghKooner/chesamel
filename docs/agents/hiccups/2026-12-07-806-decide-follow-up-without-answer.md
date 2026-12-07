---
date: 2026-12-07
ticket: 806
cost: a few minutes deciding whether to stop with needs-info
followUp: none
---

## What happened

#806's body says "Kind: decide, so it needs the Project Manager's answer before it starts" and "The Project Manager's answer below settles what to do", but it has no answer from the Project Manager: its only comment is the Coordinator's refresh. #804's own `## Follow-ups` listed this item as `kind: copy-live` (quoted on #790 in the context file), and its body names the approach outright ("record their own times like the Review job"), so nothing was left to decide. The follow-up template's `decide` wording was copied onto a ticket whose item wasn't a `decide` one, or the item changed kind between the pull request's body and the opened ticket.

## Workaround

Built it as the ticket names it, copying `review.yml`'s verdict pattern, with no `needs-info`, since the ticket and #790's Settled decisions leave no choice open.
