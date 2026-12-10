---
date: 2026-12-10
ticket: 1175
cost: one existing test left red, for the Project Manager to change
followUp: none
---

## What happened

Judging the Project Manager's own pull request by its commits and pushes (#1175) changed what `tests/site-agents-call-count.spec.ts`'s "REST and GraphQL counted" run of `.github/policy/run.ts` does. Its stand-in pull request is the Project Manager's, with no commits listed and no `commits` count, so it is no longer wholly theirs: the check now reads the open `paused` issues for it, which that stand-in GitHub doesn't list and answers 418. The local window building #1175 may not edit an existing test.

## Workaround

None in the pull request: it says which lines the test needs. Given a commit by the Project Manager, `commits: 1`, `head.repo.full_name: 'owner/repo'` and an `/activity` route whose one entry has `after: 'h1'` and the Project Manager as actor, the same run is wholly theirs and counts `This run: 10 GitHub calls (REST 8, GraphQL 2)`, the one more call being the branch's activity. A stand-in that leaves the commits empty for a Project Manager pull request now tests a pull request that isn't theirs.
