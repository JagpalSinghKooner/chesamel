---
date: 2026-12-08
ticket: 953
cost: one needs-human stop and one restart by the Project Manager
followUp: none
---

## What happened

Fix round 1 on #975 dropped its one `## Follow-ups` item because the Project Manager had answered on #953 "(a): drop it and write None". The Report job's lost-follow-up check (`lostFollowUps()` in `.github/agents/follow-ups-kept.ts`, #337) has no way to see that answer, so it still added `needs-human` (chesamel-bot's comment on #953, 12:31 UTC, run https://github.com/JagpalSinghKooner/chesamel/actions/runs/48059296125). The Project Manager then had to confirm the loss a second time ("The loss is intended", 12:31 UTC). The run had said it expected this stop in its final message.

## Workaround

None needed: the Project Manager's confirming comment restarted the ticket, and this run merged `main` (#976, ADR-0016 decisions 42 and 43) and noted the confirmation in the pull request's handoff.
