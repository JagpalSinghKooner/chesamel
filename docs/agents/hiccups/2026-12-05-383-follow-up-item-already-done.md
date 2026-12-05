---
date: 2026-12-05
ticket: 383
cost: two Agent review send-backs and a needs-info stop, waiting on the Project Manager
followUp: a question posted on #383 (2026-12-05T01:09:39Z)
---

## What happened

Pull request #403's only `## Follow-ups` item (`existing: #359`, the description's paragraph and list spacing) went stale when #386 (ddb5fb9) made that spacing live's on `main`. The Reviewer sends back the pull request until the item is removed, but the Developer's run rules say never to drop a `## Follow-ups` item or its `existing: #n`, "even when a finding asked", and the Report job stops a run that loses one with `needs-human`. A finding and a run rule ask for opposite things, and no Role run can settle it.

## Workaround

Kept the item, fixed the review's other findings in the pull request body, and asked the Project Manager on #383 to drop the item by hand or to confirm dropping it.
