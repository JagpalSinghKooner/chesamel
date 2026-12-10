---
date: 2026-12-10
ticket: 1174
cost: two existing tests left red for the Project Manager to change
followUp: none
---

## What happened

Limiting `closeAlsoTickets()` to open Role tickets under the merged ticket's parent turned two tests in `tests/site-agents-also-tickets.spec.ts` red. Their stand-in GitHub gives #965 no `role:` label and no parent, and the second expects an already closed issue to come back as closed. The local build may not edit an existing test.

## Workaround

None in this pull request: the two tests are named in its open questions. Their fixtures need a `role:` label, a `/issues/965/parent` and `/issues/964/parent` route, the `ticket` option, and the second test's expectation changed to `[]`, since a closed issue is now refused.
