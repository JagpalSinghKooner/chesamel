---
date: 2026-12-04
ticket: 340
cost: one fix round; a possible duplicate decide ticket
followUp: "None yet: the fix-round context could list the open follow-up tickets of the ticket's parent"
---

## What happened

The `Agent review` of 4ebba13 sent #343 back because the register row for the phone meta-row layout (`docs/changes-from-live.md`, the open role's hero) named only #231 (closed) and #340, and asked to point it at "the open phone-layout ticket that #231's follow-ups opened from #304", or, if none exists, to add a `kind: decide` follow-up. The fix round can't read issues (`gh issue view` and `gh api` are not allowed), and neither the context file nor the repo names such a ticket (searched `docs/changes-from-live.md`, `docs/agents/hiccups/` and `git log`), so the run can't tell whether one exists.

The same build run also stopped with `needs-human` from the #171 backstop: a refused `python3 -` edit of `docs/changes-from-live.md` was matched as the "measurement table" step, though `measure.mjs` itself ran (the Reviewer re-measured and confirmed).

## Workaround

Added a `kind: decide` follow-up for the phone layout and pointed the row at it. If #304 already opened a ticket for it, the Project Manager closes one of the two as a duplicate.
