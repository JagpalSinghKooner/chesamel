---
date: 2026-12-09
ticket: 1161
cost: Two failed local spec runs and about 15 minutes; the run rules were also trimmed to stay under the context budget
followUp: none
---

## What happened

Two existing specs disagreed about the work job's first step once the model's job no longer mints an App token. `site-agents-gh-api-limit.spec.ts` wants the `gh-api-limit` action before any step that runs `gh` on the job token, but `site-agents-role-times.spec.ts` wanted `started` first and the App mint last before `ended`. Separately, adding the "you never push" paragraph to the four run-rules files pushed them over the #1037 context-part budget.

## Workaround

Made `gh-api-limit` step 0 and let the role-times spec allow it ahead of `started`, with `ended` as the last step when there is no mint. Shortened the run-rules wording until the budget test passed, without raising the budgets.
