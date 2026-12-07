---
date: 2026-12-07
ticket: 569
cost: a rebase run that can't leave its pull request green, because main itself fails 2 tests
followUp: For the Project Manager: a ticket to give `coordinator-watch.yml`'s `watch` job the `gh-api-limit` step (#586) and add it to the list in `tests/site-agents-gh-api-limit.spec.ts`
---

## What happened

The rebase run on #669 merged `origin/main` (head 351ac13). Running the touched specs, `npx playwright test tests/site-agents-gh-api-limit.spec.ts …` printed 2 failures, both in `tests/site-agents-gh-api-limit.spec.ts`: "every job running gh on the job token is found" (the list it found had `coordinator-watch.yml:watch` added) and "coordinator-watch.yml:watch installs the wait first and its cap fits it (#586)" ("never installs the wait"). `git diff origin/main --name-only -- .github/workflows/coordinator-watch.yml tests/site-agents-gh-api-limit.spec.ts` printed nothing, so both files are as on `main`, and `main` fails these tests itself. `git log --oneline -3 origin/main -- <both files>` printed 351ac13 (#586, the check) and 48bbe16 (#632, the new `coordinator-watch.yml` job running `gh` on the job token): the two merged one after the other, and neither saw the other.

## Workaround

None in this run: a rebase run changes nothing beyond the merge, and the files belong to other tickets. `Build and test` on #669 will stay red on these 2 tests until `main` is fixed.
