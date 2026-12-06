---
date: 2026-12-05
ticket: 435
cost: one extra round with the Project Manager (decisions 7 and 8), and sub-issue #447 for the morning
followUp: "#447"
---

## What happened

#435's decisions named only decision 4 (`usage-limit-wait.yml`'s reason field) as a workflow change. Reading the workflows showed the opposite: decision 4 needs none (the reason rides inside the JSON `payload` input), while decision 3 does (the Report job's bot token has no Actions permission, so it can't read the work job's log; it needs the job's own `github.token`) and so does decision 6 (the forwarder holds no token that can comment).

## Workaround

The Decider took it to the Project Manager: decision 7 (the forwarder comments with its own `GITHUB_TOKEN`, `issues: write`) and decision 8 (every workflow change goes into one `ready-for-human` sub-issue, #447). The code reads an optional `JOB_TOKEN` and, without it, behaves as before.

## Lesson

Before settling a decision that adds an API call to a job, check which token that job holds and what that token's permissions allow.
