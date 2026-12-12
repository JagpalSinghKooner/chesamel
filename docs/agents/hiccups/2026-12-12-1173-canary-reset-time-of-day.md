---
date: 2026-12-12
ticket: 1173
cost: One failed test in the rebase run's touched specs. Unverified: any CI run fails the same way whenever 11pm UTC is over 345 minutes away (roughly outside 17:15 to 23:00 UTC)
followUp: Fixed in PR #1284 (the test's reset is now written relative to now)
---

## What happened

Merging `main` into #1173's branch, `npx playwright test tests/site-agents-canary-scripts.spec.ts` (main's, unchanged by this branch: `git diff --stat origin/main -- tests/site-agents-canary-scripts.spec.ts .github/agents/canary-record.ts` printed nothing) failed at 07:01 UTC on "on the usage limit it records nothing and passes a canary wait on": its summary says `resets 11pm (UTC)` with no fixed clock, so when 11pm is over 345 minutes away `canary-record.ts` records a failure instead of waiting, and the test's `writes(r.calls)` came back with one `POST /check-runs` titled "The usage limit".

## Workaround

None in a rebase run (it changes nothing else). Every other touched spec passed.

## Fixed

CI's `Build and test` on a6ed462 then failed on the same test (shard 1), so the next fix run on #1284 wrote the test's reset relative to now: the hour after next in UTC (`soonReset()` in the spec), 60 to 120 minutes away at any time of day. `tests/site-agents-canary.spec.ts` and `tests/site-agents-usage-limit.spec.ts` already pass a fixed `now`, so they were left as they are.
