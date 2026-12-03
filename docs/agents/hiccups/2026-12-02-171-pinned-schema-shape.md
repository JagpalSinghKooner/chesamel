---
date: 2026-12-02
ticket: 171
cost: a design change before building, no time lost
followUp: none
---

## What happened

#171 Q3 asks for a `blocked` answer in the Reviewer's verdict schema. `tests/site-agents-review.spec.ts` pins the verdict enum to `pass` and `send_back` and the required fields, and `tests/site-agents-run-summary.spec.ts` pins the run summary to exactly `finalMessage`, `turns` and `refused` (`toEqual`). Changing an existing test waits for the Project Manager, so either shape change would have held the pull request.

## Workaround

`blocked` is an optional `{ step, error }` property of the verdict (present means blocked, whatever `verdict` says), and the run summary's `blocked` list is present only when there is one. Both existing tests pass unchanged.
