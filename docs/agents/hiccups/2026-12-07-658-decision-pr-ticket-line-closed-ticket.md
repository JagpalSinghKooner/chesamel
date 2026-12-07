---
date: 2026-12-07
ticket: 658
cost: #658 closed for about 2 hours with its code unbuilt
followUp: none
---

## What happened

The local window wrote ADR-0014 (the Project Manager's answer on #658) in PR #662 and gave its body the line `Ticket: #658`. When #662 merged, the Coordinator's new `watch` (#632, PR #678) closed #658 as "its pull request merged", although #658's code (dropping `PM_ONLY_ROLES` from the `Policy check`, the `## For the Project Manager` section) wasn't built yet. The window noticed at 03:40 UTC because PR #691's `Policy check` still cited the old rule, reopened #658 and re-applied `ready-for-agent`; the Harness Developer built it in PR #700.

## Workaround

A pull request that only records a decision (an ADR, GLOSSARY.md) for a ticket whose work is still to be built must not name that ticket in either place `ticketOf()` reads (`.github/agents/engine.ts:126-131`): no `Ticket: #<n>` line, and a branch that doesn't start with `<n>-` (for example `decision-<n>-<slug>`). Refer to it as `Refs #<n>` in the body. `watch`, the after-merge job and the dispatcher all read the ticket through `ticketOf()`, which falls back to the branch name when there is no `Ticket:` line, so either one counts as "this pull request does the ticket".
