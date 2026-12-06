---
date: 2026-12-06
ticket: 458
cost: The ticket's open question (does GitHub's GraphQL API expose an issue's blockers?) couldn't be answered before building; the pull request ships the query with a per-ticket fallback
followUp: none
---

## What happened

#458's second decision depends on an "Unverified:" claim: that GitHub's GraphQL API exposes issue dependencies (`Issue.blockedBy`). The Developer's run can't check it: its commands allow no `gh api`, `curl`, web fetch or `node` script that would ask GitHub, the checkout has no copy of GitHub's GraphQL schema, and `status.yml` runs `main`'s copy only, so the query can't be tried before the merge. Three existing tests also read `status.ts`'s source for lines this ticket moved to the new `status-reads.ts`, so they had to change.

## Workaround

Built the one-query version (`readBlockers()` in `.github/agents/status-reads.ts`). If GitHub refuses the query, the run logs a `::warning::` naming the error and reads each ticket's blockers as before, so the status issue stays right either way. The first status run after the merge shows which path ran: its log says "Blockers of n ready tickets read in one query" or "one ticket at a time", and its summary's "This run: n GitHub calls" line gives the count. The three tests now read `status-reads.ts` where the code moved.
