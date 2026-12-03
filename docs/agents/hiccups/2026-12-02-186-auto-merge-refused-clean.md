---
date: 2026-12-02
ticket: 186
cost: a hand merge of #185, and a follow-up ticket (#186)
followUp: "#186"
---

## What happened

On #185, the first Lesson pull request, the Project Manager approved after every required check was already green. The answer job asked GitHub to turn on auto-merge, and GitHub refused it: "Pull request Pull request is in clean status" (the job's fallback comment on #185 quotes it). Auto-merge only waits for checks still to come; a pull request that can merge now has nothing to wait for, so GitHub refuses it instead of merging.

## Workaround

The fallback commented, and #26's window merged #185 by hand as `chesamel-bot` (13:51 UTC, 2 Dec 2026, `gh pr view 185 --json mergedBy` shows `app/chesamel-bot`). #186 makes the answer job squash-merge it directly in that case, after re-reading that the Project Manager's latest review approves the current head.
