---
date: 2026-12-06
ticket: 569
cost: a gap left open, and no way to file it as a follow-up ticket
followUp: For the Project Manager: whether a 30-minute model job stopped by its time cap while github.ts waits for the API reset should count as the API limit too
---

## What happened

#569's settled test (the builder's, #435: chesamel-bot's `rate_limit` at 0 with the reset ahead, and `API rate limit exceeded` in the model job's log) is now applied by the review, Coordinator and Designer close-outs, after the turn and time caps as for builders. The case the ticket's "Why" names, a context script's wait in `rate-limit.ts` (up to 60 minutes) cut off by the 30-minute cap, still stops for a person: the time cap is checked first, and while it waits `fetchWithLimit` logs "refused for GitHub's API limit", not `API rate limit exceeded` (`.github/agents/rate-limit.ts`). The `## Follow-ups` shape has no `harness-developer` role (`TICKET_ROLES` in `.github/agents/coordinator-rules.ts`), so the question couldn't be filed as a follow-up for the engine.

## Workaround

Built the settled test unchanged and raised the gap in the pull request's handoff and here, for the Project Manager to decide.
