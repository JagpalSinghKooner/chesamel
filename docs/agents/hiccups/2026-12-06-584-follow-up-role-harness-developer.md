---
date: 2026-12-06
ticket: 584
cost: a fix round on PR #673
followUp: none
---

## What happened

`Agent review` sent back PR #673 for leaving the same unclear "`consolidation.yml` is unchanged" clause in `docs/agents/handoff.md` with `## Follow-ups` "None", and suggested a follow-up item with `role: harness-developer`. A follow-up can't name that Role: `TICKET_ROLES` in `.github/agents/coordinator-rules.ts:27` lists only `content-writer`, `designer`, `developer` and `seo-specialist` (`grep -n "TICKET_ROLES =" .github/agents/coordinator-rules.ts`), and `.github/agents/follow-ups.ts:93` refuses any other, which would open no follow-up and leave the ticket on `needs-human`. So a Harness Developer has no way to file gate work it finds as a follow-up.

## Workaround

Reworded the clause in `docs/agents/handoff.md` in the same pull request (inside the Harness Developer's scope), so nothing found was left undone.
