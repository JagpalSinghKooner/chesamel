---
date: 2026-12-02
ticket: 26
cost: the first Lesson pull request (#185) merged by hand instead of on the approval
followUp: "#186"
---

## What happened

The Project Manager approved Lesson pull request #185 after every required check was already green. The Drop or merge job asked GitHub to turn on auto-merge, and GitHub refused: "Pull request is in clean status". Auto-merge only queues a pull request that is still waiting on checks. A clean one has to be merged directly. Neither #26's code nor its tests covered this case, though it will be the usual one: the Project Manager reviews a Lesson pull request after its checks finish.

## Workaround

The fallback worked: no red run, and a comment asked for a hand merge. #26's window squash-merged #185 as `chesamel-bot`. #186 makes the job merge directly when the pull request is already clean.
