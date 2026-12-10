---
date: 2026-12-10
ticket: 1174
cost: two existing tests went red until the Project Manager approved changing them
followUp: Fixed in this pull request, the two tests updated with the Project Manager's approval of 10 Dec 2026
---

## What happened

Limiting `closeAlsoTickets()` to open Role tickets under the merged ticket's parent turned two tests in `tests/site-agents-also-tickets.spec.ts` red. Their stand-in GitHub gave #965 no `role:` label and no parent, and the second expected an already closed issue to come back as closed. The local build may not edit an existing test without the Project Manager's approval.

## Workaround

The Project Manager approved the change on 10 Dec 2026. The two tests now give #965 a `role:` label, route `/issues/964/parent` and `/issues/965/parent` to one parent and pass `ticket: 964`; the second expects `[]` with #965 refused, and keeps its re-run check on an open #965 whose handoff is already posted.
