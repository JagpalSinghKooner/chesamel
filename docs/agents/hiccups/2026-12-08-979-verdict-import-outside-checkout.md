---
date: 2026-12-08
ticket: 979
cost: every pull request blocked for about an hour; one merge through a one-off bypass the Project Manager allowed
followUp: "#981"
---

## What happened

#975 (#953) made `.github/agents/slack-approval.ts` import `../policy/slack-approved.ts`. Every test and review ran with the whole repository and passed, but the `Agent review` Verdict job checks out `.github/agents` alone, so from that merge every Verdict crashed with `ERR_MODULE_NOT_FOUND` and no pull request could get a green `Agent review` (first seen on #978). The fix couldn't pass the broken review either.

## Workaround

The local window copied `slack-approved.ts` into `.github/agents` with a test keeping the copies equal (#980). With the Project Manager's yes, it added a pull-request-only admin bypass to the `Protect main` ruleset, merged #980 from their account, removed the bypass at once and checked the ruleset matched its saved copy. #981 adds a test that every step's script loads with only its job's checkout.
